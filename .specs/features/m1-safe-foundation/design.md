# M1 — Safe to Build On Design

**Spec**: `.specs/features/m1-safe-foundation/spec.md`
**Status**: Draft

---

## Architecture Overview

Authentication and authorization split into three layers: `AuthGuard` proves who the caller is and that the account is usable, `RolesGuard` checks the role against `@Roles`, and a pure policy function decides the self-edit rule. The role and `isActive` are read once per request from the database (AD-006); Redis arrives only in M3.

```mermaid
sequenceDiagram
    participant C as Client
    participant AG as AuthGuard
    participant DB as PostgreSQL
    participant RG as RolesGuard
    participant CT as Controller
    C->>AG: request with accessToken cookie
    AG->>AG: verify JWT (RS256)
    AG->>DB: findAccessById(sub)
    DB-->>AG: { role, isActive } or null
    alt account absent or inactive
        AG-->>C: 401
    else active
        AG->>RG: request.user = { id, role }
        alt role not permitted
            RG-->>C: 403
        else permitted
            RG->>CT: continue
            CT-->>C: response
        end
    end
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
| --- | --- | --- |
| JWT verification | `src/auth/auth.guard.ts` | Keep the `verifyAsync` call; add the access lookup after it |
| Bcrypt hashing | `src/auth/auth.service.ts:24` | Reuse `hashPassword` in the seed |
| User repository | `src/user/user.service.ts:45` | Add a typed lookup instead of the string-column `findByColumn` |
| Zod validation | `src/user/user.controller.ts:85` | Keep; the unknown-property 422 already comes from it |
| Exception filters | `src/common/filters/` | Unchanged; the new 401/403 use Nest exceptions |
| TypeORM setup | `src/app.module.ts:31` | Keep the connection; turn `synchronize` off and register migrations |

### Integration Points

| System | Integration Method |
| --- | --- |
| PostgreSQL | TypeORM `AppDataSource` shared by the app, the CLI and the seed |
| Docker Compose | An init script creates the `esquadri_test` database for e2e |
| Jest | A second config (`test/jest-e2e.json`) runs supertest suites serially |

---

## Components

### AppDataSource

- **Purpose**: One connection definition used by the Nest app, the migration CLI and the seed.
- **Location**: `src/database/data-source.ts`
- **Interfaces**: `export const AppDataSource: DataSource`
- **Dependencies**: `dotenv`, `typeorm`, `pg`
- **Reuses**: The entities and env keys already in `app.module.ts`

### Initial schema migration

- **Purpose**: Create `user` and `one_time_password` from empty, with `role varchar(20)`.
- **Location**: `src/database/migrations/1-initial-schema.ts`
- **Dependencies**: `AppDataSource`
- **Reuses**: The entity definitions as the source of column types

### UserService.findAccessById

- **Purpose**: Return `{ id, role, isActive }` for a user id, or `null`.
- **Location**: `src/user/user.service.ts`
- **Interfaces**: `findAccessById(id: string): Promise<UserAccess | null>`
- **Dependencies**: `Repository<User>`

### AuthGuard (modified)

- **Purpose**: Verify the access token, load the access record, reject absent or inactive accounts, attach `request.user`.
- **Location**: `src/auth/auth.guard.ts`
- **Interfaces**: `canActivate(context): Promise<boolean>`
- **Dependencies**: `JwtService`, `UserService`
- **Reuses**: The existing RS256 verification and the refresh-token branch

### RolesGuard and `@Roles`

- **Purpose**: Allow a handler only when the authenticated role is listed.
- **Location**: `src/auth/roles.guard.ts`
- **Interfaces**: `Roles(...roles: string[]): MethodDecorator`, `RolesGuard.canActivate(context)`
- **Dependencies**: `Reflector`, `request.user.role`

### canPatchUser

- **Purpose**: Decide whether an actor may change a target's property.
- **Location**: `src/user/user.policy.ts`
- **Interfaces**: `canPatchUser(actor: { id: string; role: string }, targetId: string, property: string): boolean`
- **Dependencies**: none (pure)

### Admin seed

- **Purpose**: Create the first admin from environment variables, idempotently.
- **Location**: `src/database/seeds/admin.seed.ts`
- **Interfaces**: `seedAdmin(dataSource: DataSource, env: NodeJS.ProcessEnv): Promise<'created' | 'exists'>`
- **Dependencies**: `AppDataSource`, `bcrypt`

### e2e harness

- **Purpose**: Build the Nest app against the test database, reset the schema, and expose authenticated requests.
- **Location**: `test/jest-e2e.json`, `test/support/database.ts`
- **Dependencies**: `@nestjs/testing`, `supertest`, `AppDataSource`

---

## Data Models

### User

Unchanged except `role`, which is widened from `varchar(5)` to `varchar(20)`. `isActive`, `deletedAt` and the soft-delete rule stay as they are.

```typescript
interface UserAccess {
  id: string
  role: 'user' | 'admin'
  isActive: boolean
}
```

### Request context

`request.user` replaces `request.headers.user` as the authenticated identity carrier. It holds `{ id, role }`; `whoIAm` returns it, and controllers read it instead of a header.

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
| --- | --- | --- |
| Malformed or expired token | 401 from `AuthGuard` | Re-login |
| Token user absent or inactive | 401 from `AuthGuard` | Re-login |
| Role not permitted | 403 from `RolesGuard` | Action refused |
| Self-edit of a role by a non-admin | 403 from `canPatchUser` | Role unchanged |
| Unknown patch property | 422 from Zod | Validation error |
| Duplicate username or email | 409 from the controller | Conflict message |
| Seed without `ADMIN_*` | Non-zero exit, no user created | Operator fixes `.env` |

---

## Risks & Concerns

| Concern | Location (file:line) | Impact | Mitigation |
| --- | --- | --- | --- |
| Any authenticated user can promote themselves | `user.controller.ts:165` → `user.service.ts:60` | Full privilege escalation | M1 T10 closes it; e2e proves it |
| `synchronize: true` | `app.module.ts:39` | Schema rewrites at boot, no history | T4/T5 replace it; dev DBs are recreated |
| `role` truncated at 5 chars | `user.entity.ts:66` | `manager` cannot exist later | Migration widens to 20 |
| Identity passed through a header | `auth.guard.ts:36` | A client can send its own `user` header | T7 moves it to `request.user` |
| `findByColumn` takes an arbitrary column name | `user.service.ts:45` | Unsafe string reaches the query builder | New typed `findAccessById`; existing callers keep literals |
| No tests exist | repository | Hardening cannot be proven | T3 adds the e2e harness before any auth change |
| `whoIAm` returns a bare id | `auth.controller.ts:128` | Client cannot render admin UI | T11 returns `{ id, role }` |
| Fastify request typing | `src/main.ts:16` | `request.user` is not typed | Extend the Fastify request interface in T7 |

> No concern left without a mitigation.

---

## Tech Decisions (only non-obvious ones)

| Decision | Choice | Rationale |
| --- | --- | --- |
| Authorization composition | AuthGuard loads access; RolesGuard checks `@Roles`; pure function for self-edit | Confirmed with the user; one read of the user, rule testable without HTTP |
| Access read | Database per authenticated request | AD-006; Redis deferred to M3 |
| Migration execution | Explicit `yarn migration:run`, not on boot | Visible deploy step, no race between instances |
| Test database | `esquadri_test`, created by a docker-compose init script | Keeps e2e off development data |
| Seed | Standalone `ts-node` script | Idempotent, no boot-time side effects |
| Test isolation | Serial Jest run, schema reset per suite | One database shared by e2e suites |
