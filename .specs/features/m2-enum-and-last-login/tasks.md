# M2 — Controlled Role Enum and Last Login Tasks

## Execution Protocol (MANDATORY -- do not skip)

Implement these tasks with the `tlc-spec-driven` skill: **activate it by name and follow its Execute flow and Critical Rules.** Do not search for skill files by filesystem path. The skill is the source of truth for the full flow (per-task cycle, sub-agent delegation, the walk, check_proofs, the Verifier and the screens sub-agent).

**If the skill cannot be activated, STOP and tell the user - do not proceed without it.**

---

**Design**: `.specs/features/m2-enum-and-last-login/design.md`
**Status**: Draft
**Approved**: 2026-12-21 - user: "Aprovado"
**Build**: `yarn build; yarn typecheck; yarn lint:check`
**Run unit**: `yarn test --runInBand --verbose`
**Run e2e**: `yarn test:e2e --runInBand --verbose`

---

## Test Coverage Matrix

> Generated from codebase, project guidelines, and spec - confirm before Execute. Guidelines found: `AGENTS.md` (e2e for behaviour, unit for pure logic), `package.json` Jest config.

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| --- | --- | --- | --- | --- |
| Migrations | e2e | Enum type created and applied, `lastLoginAt` column exists nullable, second run no-op | `test/**/*.e2e-spec.ts` | `yarn test:e2e` |
| Controllers and routes | e2e | Every route in scope: happy + edge + error | `test/**/*.e2e-spec.ts` | `yarn test:e2e` |
| Service (lastLoginAt write) | e2e (it is exercised through the login route) | Successful login sets `lastLoginAt` + `updatedAt`; failed login leaves it unchanged | `test/**/*.e2e-spec.ts` | `yarn test:e2e` |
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

### Phase 1: Schema and telemetry write

```
T1 → T2 → T4
```

### Phase 2: Create path validation

```
T3
```

---

## Task Breakdown

### Phase 1: Schema and telemetry write

#### T1: Constrain the role column to the user_role_enum migration

**What**: Add `src/database/migrations/2-user-role-enum.ts` (create type `user_role_enum` as enum of `user`,`admin`; alter the `user.role` column to that type) and change the User entity role column to `type: 'user_role_enum'`; replace the obsolete migration e2e test that inserts a 20-character role with a test asserting the role column is the enum type and that an out-of-domain insert is rejected.
**Where**: `src/database/migrations/2-user-role-enum.ts`, `src/user/entities/user.entity.ts`, `test/migrations.e2e-spec.ts`
**Depends on**: None
**Reuses**: the `1-initial-schema.ts` migration template, the entity definitions
**Requirement**: BASE-22

**Done when**:

- [ ] `resetDatabase()` leaves a `user_role_enum` type in the database and the `user.role` column using it
- [ ] The obsolete 20-character role test is replaced by an out-of-domain insert rejection test
- [ ] Gate check passes: `yarn test && yarn test:e2e`
- [ ] Test count updated accordingly

**Tests**: e2e
**Gate**: full

**Commit**: `feat(db): constrain the role column to the user_role_enum`

---

#### T2: Add the lastLoginAt migration and entity column

**What**: Add `src/database/migrations/3-add-last-login-at.ts` (add column `lastLoginAt`, type `timestamp`, nullable) and add `lastLoginAt: Date | null` to the User entity; extend the migration e2e suite to prove the column exists and is nullable.
**Where**: `src/database/migrations/3-add-last-login-at.ts`, `src/user/entities/user.entity.ts`, `test/migrations.e2e-spec.ts`
**Depends on**: T1
**Reuses**: the `1-initial-schema.ts` migration template, the entity column patterns
**Requirement**: BASE-23, BASE-24

**Done when**:

- [ ] The migrated schema has `lastLoginAt` on the `user` table, nullable
- [ ] Gate check passes: `yarn test && yarn test:e2e`
- [ ] Test count updated accordingly

**Tests**: e2e
**Gate**: full

**Commit**: `feat(db): add the lastLoginAt column`

---

#### T4: Record lastLoginAt on successful login

**What**: Add `UserService.touchLastLogin(userId)` (sets `lastLoginAt` and `updatedAt` to the current time for the user) and call it in `AuthController.login` after credential validation (password path and OTP path), before the 200 response; add e2e tests: a successful login sets `lastLoginAt` (and refreshes `updatedAt`), a failed login leaves `lastLoginAt` unchanged.
**Where**: `src/user/user.service.ts`, `src/auth/auth.controller.ts`, `test/auth.e2e-spec.ts`
**Depends on**: T2
**Reuses**: the login flow in `AuthController.login`, the user repository update patterns
**Requirement**: BASE-23, BASE-24

**Done when**:

- [ ] A successful login records `lastLoginAt` and refreshes `updatedAt` on the user
- [ ] A failed login leaves `lastLoginAt` unchanged
- [ ] Gate check passes: `yarn test && yarn test:e2e`
- [ ] Test count: 2 e2e tests pass

**Tests**: e2e
**Gate**: full

**Commit**: `feat(auth): record lastLoginAt on successful login`

---

### Phase 2: Create path validation

#### T3: Re-tighten the create path role validation

**What**: Change the create schema in `src/user/user.controller.ts` from `z.string().max(20).nullable().optional()` to `z.enum(['user', 'admin']).optional()`; replace the obsolete user e2e test that creates a user with `role: 'manager'` (201) with a test that the same request returns 422 and creates no user.
**Where**: `src/user/user.controller.ts`, `test/user.e2e-spec.ts`
**Depends on**: None
**Reuses**: the patch-path role validation in `UserService.isValidePathUserDto`
**Requirement**: BASE-21

**Done when**:

- [ ] A create with a role outside {`user`, `admin`} returns 422 and creates no user
- [ ] Valid roles (`user`, `admin`) still create users (201) - existing tests keep passing
- [ ] Gate check passes: `yarn test && yarn test:e2e`
- [ ] Test count: the 'manager' test is replaced by a 422 test

**Tests**: e2e
**Gate**: full

**Commit**: `feat(user): restrict the create role to the enum domain`

---

## Checks

**C1** - A create with a role outside {`user`, `admin`} returns 422 and creates no user (BASE-21, AC 1)
Proof: run e2e | ✓ rejects a create with a role outside the enum domain and creates no user

**C2** - The user role column is the `user_role_enum` type (BASE-22, AC 2)
Proof: run e2e | ✓ creates the user and one_time_password tables on an empty database

**C3** - A successful login records lastLoginAt (BASE-23, AC 1)
Proof: run e2e | ✓ records lastLoginAt on a successful login

**C4** - A failed login leaves lastLoginAt unchanged (BASE-24, AC 2)
Proof: run e2e | ✓ leaves lastLoginAt unchanged on a failed login

---

## Handoff

The feature's live state, written as it happens - a compaction gives no warning.

**Settled mid-build:** none
**Dispatched:** none
**Walked:** not walked yet - the feature has no screen

---

## Phase Execution Map

```
Phase 1 → Phase 2
```

Execution is strictly sequential - there is no intra-phase parallelism. A single agent (or batch worker) works one task at a time, in order.
