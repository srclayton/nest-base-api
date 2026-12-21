# M2 — Controlled Role Enum and Last Login Design

**Spec**: `.specs/features/m2-enum-and-last-login/spec.md`
**Status**: Draft

---

## Architecture Overview

Two schema changes, each its own TypeORM migration (AD-003: `synchronize` stays `false`; every schema change is a migration). The first replaces the `user.role` column from `varchar(20)` with the native Postgres enum type `user_role_enum` (values `user`, `admin`). The second adds a nullable `lastLoginAt` timestamp to `user`. The create path Zod is re-tightened to the enum domain, and the login flow writes `lastLoginAt` (together with `updatedAt`) on the successful path.

```mermaid
graph TD
    A[Admin creates user] --> B[UserController create schema]
    B --> C{role in {user, admin}?}
    C -- no --> D[422, no user]
    C -- yes --> E[userService.create]
    E --> F[(PostgreSQL user.role enum)]
    A --> G[User login with valid credentials]
    G --> H[AuthController.login]
    H --> I[UserService.touchLastLogin]
    I --> J[(PostgreSQL user.lastLoginAt)]
```

---

## Approaches

| # | Approach | Trade-offs | Recommendation |
| --- | --- | --- | --- |
| 1 | Native Postgres enum: `CREATE TYPE "user_role_enum" AS ENUM ('user', 'admin')` + `ALTER TABLE ... TYPE ... USING ...`, and the entity declares the column with type `user_role_enum` | DB enforces the domain; matches the spec assumption; entity passes the type name through (TypeORM `normalizeType` does not mangle unknown type names) | **Chosen** |
| 2 | `simple-enum` (CHECK constraint) | Fully supported by TypeORM entity + migrations; less strict at the database level | Rejected: the spec assumes the native enum |
| 3 | Keep `varchar(20)` and rely on Zod only | No database enforcement; the verifier finding F2 remains open | Rejected: leaves the domain boundary unenforced |

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
| --- | --- | --- |
| Initial schema migration | `src/database/migrations/1-initial-schema.ts` | Template for the two new migrations: `queryRunner.query`, `MigrationInterface.up/down` |
| Zod enum validation for patch role | `src/user/user.service.ts` (`isValidePathUserDto`) | Same `z.enum(['user', 'admin'])` for the create path |
| `UserService` repository access | `src/user/user.service.ts` | New `touchLastLogin` method built on `this.userRepository` update |
| Login success path | `src/auth/auth.controller.ts` (`login`) | Call the last-login write just before returning 200, after credential validation, for both the password path and the OTP path |
| Test harness | `test/support/database.ts` (`resetDatabase`, `createTestApp`) | The new migrations are picked up by `resetDatabase()` automatically; suites keep resetting the schema |

### Integration Points

| System | Integration Method |
| --- | --- |
| PostgreSQL | Two new migrations (files `2-user-role-enum.ts`, `3-add-last-login-at.ts`) run after `1-initial-schema.ts` |
| `user` entity | Role column declared with `type: 'enum', enum: ['user','admin']`; new `lastLoginAt` column |
| Create endpoint | `POST /user` schema in `src/user/user.controller.ts` re-tightened to `z.enum(['user', 'admin'])` |

---

## Components

### Migration `2-user-role-enum`

- **Purpose**: replace the `user.role` column from `varchar(20)` with the native enum type, so only `user` and `admin` can be stored.
- **Location**: `src/database/migrations/2-user-role-enum.ts`
- **Interfaces**:
  - `class UserRoleEnum implements MigrationInterface` with `up(queryRunner: QueryRunner): Promise<void>` and `down(queryRunner: QueryRunner): Promise<void>`
- **Dependencies**: `QueryRunner`, table `user` (created by migration 1)
- **Reuses**: `queryRunner.query`, `MigrationInterface` template from `1-initial-schema.ts`

`up` runs: `CREATE TYPE "user_role_enum" AS ENUM ('user', 'admin')` and `ALTER TABLE "user" ALTER COLUMN "role" TYPE "user_role_enum" USING "role"::text::"user_role_enum"`. `down` reverses: cast back to `varchar(20)` and drop the type.

### Migration `3-add-last-login-at`

- **Purpose**: add the nullable `lastLoginAt` timestamp to the `user` table.
- **Location**: `src/database/migrations/3-add-last-login-at.ts`
- **Interfaces**:
  - `class AddLastLoginAt implements MigrationInterface` with `up(queryRunner: QueryRunner): Promise<void>` and `down(queryRunner: QueryRunner): Promise<void>`
- **Dependencies**: `QueryRunner`, table `user`
- **Reuses**: `queryRunner.addColumn` / `queryRunner.dropColumn`

`up` adds column `lastLoginAt` (`timestamp`, nullable). `down` drops it.

### User entity (`src/user/entities/user.entity.ts`)

- **Purpose**: declare the role column with TypeORM's enum support and add `lastLoginAt`.
- **Location**: `src/user/entities/user.entity.ts`
- **Interfaces**:
  - `@Column({ type: 'enum', enum: ['user', 'admin'], nullable: false, default: 'user' }) readonly role: string;`
  - `@Column({ type: 'timestamp', nullable: true }) readonly lastLoginAt: Date;`
- **Dependencies**: none at the metadata level (the DB enum is enforced by migration 2)
- **Reuses**: existing `@Column` patterns in the entity

> Note: TypeORM rejects unknown/custom column type names in entity metadata (`DataTypeNotSupportedError: Data type "user_role_enum" ... is not supported by "postgres"`). The entity therefore declares the role domain via `type: 'enum'` + `enum: ['user','admin']`; the native Postgres enum `user_role_enum` is still the database-level guarantee (migration 2).

### Create-path schema (role validation)

- **Purpose**: reject any `role` outside {`user`, `admin`} at the API boundary.
- **Location**: `src/user/user.controller.ts` (the inline `z.object` in `create`)
- **Interfaces**:
  - `role: z.enum(['user', 'admin']).optional()` (replacing `z.string().max(20).nullable().optional()`)
- **Dependencies**: Zod
- **Reuses**: the patch-path role validation in `UserService.isValidePathUserDto`

### UserService `touchLastLogin`

- **Purpose**: record a successful login on the user.
- **Location**: `src/user/user.service.ts`
- **Interfaces**:
  - `async touchLastLogin(userId: string): Promise<void>` - sets `lastLoginAt` and `updatedAt` to the current time for the user with the given id
- **Dependencies**: `this.userRepository` (update by id)
- **Reuses**: repository update patterns already in `UserService.patch` and `remove`

### AuthController.login (last-login write)

- **Purpose**: trigger the `lastLoginAt` write on the successful login path (password or OTP), after credential validation and before the 200 response.
- **Location**: `src/auth/auth.controller.ts` (method `login`)
- **Interfaces**:
  - Inject `UserService` (already exported by `UserModule`, which `AuthModule` imports via `forwardRef`)
  - After the credential check succeeds (including the OTP path), `await this.userService.touchLastLogin(user.id)`
- **Dependencies**: `UserService`
- **Reuses**: existing login flow (token generation, cookie setting happen after)

---

## Data Models

### User (updated)

```typescript
interface User {
  id: string
  username: string
  email: string
  name: string
  password: string
  role: 'user' | 'admin' // column type is the DB enum `user_role_enum`
  isActive: boolean
  lastLoginAt: Date | null // new, nullable
  createdAt: Date
  updatedAt: Date
  deletedAt: Date | null
}
```

**Relationships**: `lastLoginAt` is an attribute of the `user` table; the role domain is the DB type `user_role_enum`.

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
| --- | --- | --- |
| Admin creates a user with a role outside {`user`, `admin`} | Zod `z.enum` parse fails → 422; no user created | Validation error, nothing persisted |
| Admin creates a user without `role` | `role` stays absent; entity default `'user'` applies | User created with role `user` |
| Migration on a database containing an invalid `role` value | The `USING "role"::text::"user_role_enum"` cast fails | Migration fails loudly; dev DBs are dropped before the new migration (recorded assumption) |
| Login with unknown user | 404 (existing) | No `lastLoginAt` change |
| Login with bad password/OTP | 403 (existing) | No `lastLoginAt` change |

---

## Risks & Concerns

| Concern | Location (file:line) | Impact | Mitigation |
| --- | --- | --- | --- |
| The previous M1 e2e test `lets an admin create a user with a role longer than five characters` (role `'manager'`) now contradicts the spec (create must reject roles outside the enum) | `test/user.e2e-spec.ts` | The test fails after re-tightening | Replace that test with one asserting 422 for an invalid role; the enum-domain test is part of this feature's tasks |
| Entity column type references a DB type created only by the migration | `src/user/entities/user.entity.ts` (role column) | Without running the migrations, inserts fail with an unknown type error | Without running the migrations the column type does not exist in the DB; the e2e harness resets the schema via migrations; `yarn migration:run` is the documented deploy step (AD-003) |
| `lastLoginAt` write must refresh `updatedAt` too, or the two timestamps disagree | `UserService.touchLastLogin` | A login would change only `lastLoginAt` | The update sets both `lastLoginAt` and `updatedAt` to the same current timestamp |
| Migration numbering collisions | `src/database/migrations/` | Wrong order | Files are numbered by sequence (2, 3) after 1 |
| `updatedAt` has `onUpdate: 'CURRENT_TIMESTAMP'` but a targeted update bypasses it | `src/user/entities/user.entity.ts` | The update could leave `updatedAt` stale | The touch updates both explicitly (spec edge case) |

---

## Tech Decisions

| Decision | Choice | Rationale |
| --- | --- | --- |
| Enum storage | Native Postgres enum type `user_role_enum` (migration); entity declares the domain via `type: 'enum'` + `enum: ['user','admin']` | Spec assumption; DB enforces the domain; TypeORM entity metadata cannot reference custom type names |
| Create-path rule | `z.enum(['user', 'admin'])`, optional | The enum domain is the boundary; outside it → 422 |
| `lastLoginAt` semantics | Set only on successful login; also refreshes `updatedAt` | Spec; keeps the telemetry columns coherent |
| One migration per schema change | Two new migrations (2 and 3) | AD-003 |
