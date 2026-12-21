# M1 — Safe to Build On Tasks

## Execution Protocol (MANDATORY -- do not skip)

Implement these tasks with the `tlc-spec-driven` skill: **activate it by name and follow its Execute flow and Critical Rules.** Do not search for skill files by filesystem path. The skill is the source of truth for the full flow (per-task cycle, sub-agent delegation, the walk, check_proofs, the Verifier and the screens sub-agent).

**If the skill cannot be activated, STOP and tell the user - do not proceed without it.**

---

**Design**: `.specs/features/m1-safe-foundation/design.md`
**Status**: Draft
**Approved**: 2026-12-07 - user: "Aprovado"
**Build**: `yarn build; yarn typecheck; yarn lint:check`
**Run unit**: `yarn test --runInBand --verbose`
**Run e2e**: `yarn test:e2e --runInBand --verbose`

---

## Test Coverage Matrix

> Generated from codebase, project guidelines, and spec - confirm before Execute. Guidelines found: `AGENTS.md` (e2e for behaviour, unit for pure logic), `package.json` Jest config.

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| --- | --- | --- | --- | --- |
| Guard and authorization logic | unit | Every branch; 1:1 to spec ACs; edge cases | `src/**/*.spec.ts` | `yarn test` |
| Policy function | unit | Every actor/property combination | `src/user/*.spec.ts` | `yarn test` |
| Controllers and routes | e2e | Every route in scope: happy + edge + error | `test/**/*.e2e-spec.ts` | `yarn test:e2e` |
| Migrations | e2e | Empty database, column widths, second run no-op | `test/**/*.e2e-spec.ts` | `yarn test:e2e` |
| Seed | e2e + unit | Create, idempotent, missing environment variable | `test/**/*.e2e-spec.ts`, `src/database/seeds/*.spec.ts` | `yarn test` + `yarn test:e2e` |
| Entities and config | none | Build gate only | - | build |

## Gate Check Commands

> Generated from codebase - confirm before Execute.

| Gate Level | When to Use | Command |
| --- | --- | --- |
| Quick | Tasks with unit tests only | `yarn test` |
| Full | Tasks with e2e/integration tests | `yarn test && yarn test:e2e` |
| Build | Config, entity and harness tasks | `yarn build && yarn typecheck && yarn lint:check` |

---

## Execution Plan

Phases are ordered and run sequentially - each phase completes before the next begins, and tasks within a phase execute in order.

### Phase 1: Foundation

```
T1 → T4 → T5
T2 → T3 → T4
```

### Phase 2: Authorization

```
T6 → T7
T6 → T8
T9
T7 → T10
T8 → T10
T9 → T10
T7 → T11
```

### Phase 3: Provisioning

```
T12
```

---

## Task Breakdown

### Phase 1: Foundation

#### T1: Create the shared TypeORM DataSource

**What**: Add `src/database/data-source.ts` exporting `AppDataSource` built from the `DB_*` environment variables, with `synchronize: false` and the migrations path; add `dotenv` as a direct dependency and the `migration:run`, `migration:revert`, `migration:generate`, `seed:admin` and `test:e2e` scripts to `package.json`.
**Where**: `src/database/data-source.ts`
**Depends on**: None
**Reuses**: `src/app.module.ts:31`
**Requirement**: BASE-14, BASE-15

**Done when**:

- [x] `AppDataSource` exports a Postgres `DataSource` with the two entities and the migrations glob
- [x] `dotenv/config` is imported so the CLI and the seed read `.env`
- [x] `yarn build` passes

**Tests**: none
**Gate**: build

**Commit**: `feat(db): add shared typeorm data source`

---

#### T2: Provision the test database

**What**: Add `docker/initdb/01-test-db.sql` creating the `esquadri_test` database, and mount `docker/initdb` into `/docker-entrypoint-initdb.d` on the `database` service in `docker-compose.yml`.
**Where**: `docker-compose.yml`
**Depends on**: None
**Reuses**: the existing `database` service
**Requirement**: BASE-15

**Done when**:

- [x] `docker compose down -v && docker compose up -d` creates both databases
- [x] `docker compose exec database psql -U encurtai -l` lists `esquadri_test`

**Tests**: none
**Gate**: build

**Commit**: `chore(db): provision the e2e test database`

---

#### T3: Add the e2e harness

**What**: Add `test/jest-e2e.json` (rootDir `..`, testRegex `test/.*\.e2e-spec\.ts$`, `maxWorkers: 1`) and `test/support/database.ts` with `resetDatabase()` (drop the public schema, run migrations), `truncate()` and `createTestApp()`.
**Where**: `test/jest-e2e.json`
**Depends on**: T2
**Reuses**: `AppDataSource`, the existing `AppModule`
**Requirement**: BASE-11 to BASE-20 (test infrastructure)

**Done when**:

- [x] `yarn test:e2e` discovers suites under `test/` and runs them serially
- [x] `resetDatabase()` leaves the schema created only by migrations
- [x] `yarn build` passes

**Tests**: none
**Gate**: build

**Commit**: `test(e2e): add the postgres e2e harness`

---

#### T4: Create the initial schema migration

**What**: Add `src/database/migrations/1-initial-schema.ts` creating `user` and `one_time_password` with the current columns and `role varchar(20)`; add `test/migrations.e2e-spec.ts` proving an empty database migrates, the role column accepts 20 characters, and a second run applies nothing.
**Where**: `src/database/migrations/1-initial-schema.ts`
**Depends on**: T1, T3
**Reuses**: the entity definitions
**Requirement**: BASE-14, BASE-15, BASE-16, BASE-17

**Done when**:

- [x] `resetDatabase()` creates both tables from the migration alone
- [x] `user.role` is `varchar(20)`
- [x] A second `runMigrations()` applies zero migrations
- [x] Gate check passes: `yarn test && yarn test:e2e`
- [x] Test count: 3 e2e tests pass

**Tests**: e2e
**Gate**: full

**Commit**: `feat(db): add the initial schema migration`

---

#### T5: Stop synchronize and register the migration

**What**: Set `synchronize: false` and register the migrations in `src/app.module.ts`; extend the migration e2e suite to prove the application boots against the migrated schema without altering it.
**Where**: `src/app.module.ts`
**Depends on**: T4
**Reuses**: `AppDataSource`
**Requirement**: BASE-14

**Done when**:

- [x] The Nest app boots with `synchronize: false`
- [x] The e2e suite creates its schema by migration and the app adds no table
- [x] Gate check passes: `yarn test && yarn test:e2e`
- [x] Test count: 4 e2e tests pass

**Tests**: e2e
**Gate**: full

**Commit**: `refactor(db): disable synchronize and register migrations`

---

### Phase 2: Authorization

#### T6: Add the access lookup

**What**: Add `UserService.findAccessById(id)` returning `{ id, role, isActive }` or `null`, with unit tests for found and absent; unit tests mock the repository.
**Where**: `src/user/user.service.ts`
**Depends on**: T5
**Reuses**: the injected `Repository<User>`
**Requirement**: BASE-11, BASE-12

**Done when**:

- [x] `findAccessById` selects only `id`, `role`, `isActive`
- [x] Unit tests cover found and absent
- [x] Gate check passes: `yarn test`
- [x] Test count: 2 unit tests pass

**Tests**: unit
**Gate**: quick

**Commit**: `feat(user): add the access lookup`

---

#### T7: Load and validate the caller in AuthGuard

**What**: Extend `src/auth/auth.guard.ts` to load the access record after verifying the token, return 401 when the account is absent or inactive, and attach `request.user = { id, role }`; keep the temporary `headers.user` assignment until T11 migrates its readers. Add the Fastify request type augmentation and unit tests with a mocked `JwtService` and `UserService`.
**Where**: `src/auth/auth.guard.ts`
**Depends on**: T6
**Reuses**: the existing RS256 verification and refresh-token branch
**Requirement**: BASE-11, BASE-12

**Done when**:

- [x] Active user passes and `request.user` is set
- [x] Absent user returns 401
- [x] Inactive user returns 401
- [x] Gate check passes: `yarn test`
- [x] Test count: 3 unit tests pass

**Tests**: unit
**Gate**: quick

**Commit**: `feat(auth): resolve the caller and reject inactive accounts`

---

#### T8: Add RolesGuard and the Roles decorator

**What**: Add `src/auth/roles.guard.ts` containing `Roles(...roles)` and `RolesGuard`, which reads the metadata via `Reflector` and allows only a matching `request.user.role`; unit tests for permitted, forbidden and no-metadata.
**Where**: `src/auth/roles.guard.ts`
**Depends on**: T6
**Reuses**: `request.user` from T7
**Requirement**: BASE-02, BASE-04, BASE-08, BASE-10

**Done when**:

- [x] A matching role is allowed
- [x] A non-matching role gets 403
- [x] A handler without `@Roles` is allowed
- [x] Gate check passes: `yarn test`
- [x] Test count: 3 unit tests pass

**Tests**: unit
**Gate**: quick

**Commit**: `feat(auth): add the roles guard`

---

#### T9: Add the self-edit policy

**What**: Add `src/user/user.policy.ts` with the pure `canPatchUser(actor, targetId, property)`; unit tests for admin on any property, a user on their own name/email, a user on their own role, a user on another's name/email, and a user on another's role.
**Where**: `src/user/user.policy.ts`
**Depends on**: None
**Reuses**: the role names defined by AD-002
**Requirement**: BASE-05, BASE-06

**Done when**:

- [x] Admin may patch every property of any user
- [x] A user may patch only their own `name` and `email`
- [x] Every other combination returns false
- [x] Gate check passes: `yarn test`
- [x] Test count: 5 unit tests pass

**Tests**: unit
**Gate**: quick

**Commit**: `feat(user): add the self-edit policy`

---

#### T10: Apply authorization to UserController

**What**: Guard `POST /user` and `DELETE /user/:id` with `@Roles('admin')`; route `PATCH /user/:id` and `GET /user/:id` through `canPatchUser` and the self-or-admin rule; read the caller from `req.user`; add `test/user.e2e-spec.ts` covering BASE-01 to BASE-12.
**Where**: `src/user/user.controller.ts`
**Depends on**: T7, T8, T9
**Reuses**: `RolesGuard`, `canPatchUser`, the existing Zod schemas
**Requirement**: BASE-01 to BASE-12

**Done when**:

- [x] Every criterion BASE-01 to BASE-12 has a passing e2e test
- [x] A non-admin cannot create, delete, promote or read another profile
- [x] Gate check passes: `yarn test && yarn test:e2e`
- [x] Test count: 12 e2e tests pass

**Tests**: e2e
**Gate**: full

**Commit**: `feat(user): enforce the admin authorization model`

---

#### T11: Return the role from whoIAm

**What**: Change `POST /auth/whoIAm` in `src/auth/auth.controller.ts` to return `message` equal to `{ id, role }` from `request.user`; migrate `deleteOTP` and `changePassword` off `request.headers.user` and remove the temporary header assignment from the guard; add an e2e test for the `whoIAm` body.
**Where**: `src/auth/auth.controller.ts`
**Depends on**: T7
**Reuses**: `request.user`
**Requirement**: BASE-13

**Done when**:

- [x] `whoIAm` returns `{ statusCode: 200, message: { id, role } }`
- [x] No controller reads `request.headers.user`
- [x] Gate check passes: `yarn test && yarn test:e2e`
- [x] Test count: 1 e2e test passes

**Tests**: e2e
**Gate**: full

**Commit**: `feat(auth): return the role from whoIAm`

---

### Phase 3: Provisioning

#### T12: Add the admin seed

**What**: Add `src/database/seeds/admin.seed.ts` exporting `seedAdmin(dataSource, env)` and a CLI entrypoint wired to `yarn seed:admin`; add `test/seed.e2e-spec.ts` for create and idempotency, and a unit test for a missing variable.
**Where**: `src/database/seeds/admin.seed.ts`
**Depends on**: T5
**Reuses**: `AuthService.hashPassword` (bcrypt cost 10), `AppDataSource`
**Requirement**: BASE-18, BASE-19, BASE-20

**Done when**:

- [x] The seed creates one active admin with a bcrypt hash
- [x] A second run leaves one admin and exits 0
- [x] A missing variable exits non-zero and creates nothing
- [x] Gate check passes: `yarn test && yarn test:e2e`
- [x] Test count: 2 e2e + 1 unit tests pass

**Tests**: e2e
**Gate**: full

**Commit**: `feat(db): seed the first admin`

---

## Checks

**C1** - An admin creating a user receives 201 and the user exists (BASE-01, AC 1)
Proof: run e2e | ✓ lets an admin create a user and rejects a duplicate email with 409

**C2** - A non-admin creating a user receives 403 and no user is created (BASE-02, AC 2)
Proof: run e2e | ✓ forbids a non-admin from creating a user

**C3** - An admin changing a role receives 200 and the role is persisted (BASE-03, AC 3)
Proof: run e2e | ✓ lets an admin change a role, rejects a missing target with 404, and applies a self-demotion on the next request

**C4** - A non-admin changing a role receives 403 and the role is unchanged (BASE-04, AC 4)
Proof: run e2e | ✓ forbids a non-admin from changing a role and rejects an unknown property with 422

**C5** - A user updating their own name receives 200 and the value is persisted (BASE-05, AC 5)
Proof: run e2e | ✓ lets a user update their own name

**C6** - A user updating another profile receives 403 (BASE-06, AC 6)
Proof: run e2e | ✓ forbids a user from updating another profile

**C7** - An admin deleting a user receives 200 and the user is soft-deleted (BASE-07, AC 7)
Proof: run e2e | ✓ lets an admin soft-delete a user

**C8** - A non-admin deleting a user receives 403 and the user stays active (BASE-08, AC 8)
Proof: run e2e | ✓ forbids a non-admin from deleting a user

**C9** - A user reading their own profile receives 200 (BASE-09, AC 9)
Proof: run e2e | ✓ lets a user read their own profile

**C10** - A non-admin reading another profile receives 403 (BASE-10, AC 10)
Proof: run e2e | ✓ forbids a non-admin from reading another profile

**C11** - An inactive user receives 401 on a guarded endpoint (BASE-11, AC 11)
Proof: run e2e | ✓ rejects an inactive user on a guarded endpoint with 401

**C12** - A token for a deleted user receives 401 on a guarded endpoint (BASE-12, AC 12)
Proof: run e2e | ✓ rejects a token whose user no longer exists with 401

**C13** - whoIAm returns the caller id and role (BASE-13, AC 13)
Proof: run e2e | ✓ returns the caller id and role from whoIAm

**C14** - The data source runs with synchronize disabled (BASE-14, AC 1)
Proof: run e2e | ✓ boots the app with synchronize disabled without altering the migrated schema

**C15** - Migrating an empty database creates both tables (BASE-15, AC 2)
Proof: run e2e | ✓ creates the user and one_time_password tables on an empty database

**C16** - The role column accepts 20 characters (BASE-16, AC 3)
Proof: run e2e | ✓ lets an admin create a user with a role longer than five characters

**C17** - A second migration run applies nothing (BASE-17, AC 4)
Proof: run e2e | ✓ applies no migration when run a second time

**C18** - The seed creates an active admin with a bcrypt password (BASE-18, AC 1)
Proof: run e2e | ✓ creates one active admin with a bcrypt password

**C19** - A second seed run leaves exactly one admin (BASE-19, AC 2)
Proof: run e2e | ✓ leaves the existing admin unchanged on a second run

**C20** - The seed exits non-zero when a variable is missing (BASE-20, AC 3)
Proof: run e2e | ✓ exits with a non-zero status when a variable is missing and creates no user

---

## Handoff

The feature's live state, written as it happens - a compaction gives no warning.

**Settled mid-build:** none
**Dispatched:** batch 1 (T1–T5) → general sub-agent at `cb222de` — returned. Batch 2 (T6–T12) → general sub-agent at `9f6aa60` — returned. Verifier → fresh sub-agent at `ff4632d` — returned (FAIL, findings F1/F2/F3); fixed in commits ec8743a, 8fb2ddb and a057f29; deterministic gate now PASS.
**Walked:** not walked yet - the feature has no screen

---

## Phase Execution Map

```
Phase 1 → Phase 2 → Phase 3
```

Execution is strictly sequential - there is no intra-phase parallelism. A single agent (or batch worker) works one task at a time, in order.
