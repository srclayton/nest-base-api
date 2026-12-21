# M2 — Hardened Auth Tasks

## Execution Protocol (MANDATORY -- do not skip)

Implement these tasks with the `tlc-spec-driven` skill: **activate it by name and follow its Execute flow and Critical Rules.** Do not search for skill files by filesystem path. The skill is the source of truth for the full flow (per-task cycle, sub-agent delegation, the walk, check_proofs, the Verifier and the screens sub-agent).

**If the skill cannot be activated, STOP and tell the user - do not proceed without it.**

---

**Design**: `.specs/features/m2-hardened-auth/design.md`
**Status**: Done
**Approved**: 2026-12-21 - user: "Aprovado, inclusive a adição das chaves no .env"
**Build**: `yarn build; yarn typecheck; yarn lint:check`
**Run unit**: `yarn test --runInBand --verbose`
**Run e2e**: `yarn test:e2e --runInBand --verbose`

---

## Test Coverage Matrix

> Generated from codebase, project guidelines, and spec - confirm before Execute. Guidelines found: `AGENTS.md` (e2e for behaviour, unit for pure logic), `package.json` Jest config.

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| --- | --- | --- | --- | --- |
| Config / validator (`env.ts`) | unit | Missing keys, empty strings, non-positive integers, no secret leakage, valid parse | `src/config/*.spec.ts` | `yarn test` |
| RateLimitService (pure in-memory state) | unit | Per-IP isolation, window expiry reset, `Retry-After` calculation | `src/common/rate-limit/*.spec.ts` | `yarn test` |
| Migrations | e2e | `one_time_password.expiresAt` column exists, non-null, second run no-op | `test/**/*.e2e-spec.ts` | `yarn test:e2e` |
| Auth controllers & routes | e2e | Enumeration-safe `401`/`202` bodies, OTP expiry on login and changePassword, active OTP reuse until changePassword | `test/**/*.e2e-spec.ts` | `yarn test:e2e` |
| RateLimitGuard / routes | e2e | `login` max+1 → `429`, `forgotPassword` max+1 → `429`, global max+1 → `429`, `Retry-After`, distinct IP unaffected | `test/**/*.e2e-spec.ts` | `yarn test:e2e` |
| Entities / `.env.example` / module wiring | none | Build gate only | - | build |

## Gate Check Commands

> Generated from codebase - confirm before Execute.

| Gate Level | When to Use | Command |
| --- | --- | --- |
| Quick | Tasks with unit tests only | `yarn test` |
| Full | Tasks with e2e/integration tests | `yarn test && yarn test:e2e` |
| Build | Config, entity and wiring tasks | `yarn build && yarn typecheck && yarn lint:check` |

---

## Execution Plan

Phases are ordered and run sequentially - each phase completes before the next begins, and tasks within a phase execute in order.

### Phase 1: Environment config validation

```
T1 → T2
```

### Phase 2: OTP expiry

```
T3 → T4
```

### Phase 3: Enumeration-safe auth responses

```
T5
```

### Phase 4: In-memory per-IP rate limiting

```
T6 → T7
```

---

## Task Breakdown

### Phase 1: Environment config validation

#### T1: Add Zod environment validator with unit tests

**What**: Create `src/config/env.ts` defining `validateEnv` and `EnvConfig` for all 26 required runtime keys (plus optional `EMAIL_CCO_ADDRESS`), enforcing positive integers (`>= 1`) for ports, `OTP_TTL_MINUTES`, and rate-limit keys, and throwing with only offending key names (never values). Add co-located unit tests in `src/config/env.spec.ts`.
**Where**: `src/config/env.ts`, `src/config/env.spec.ts`
**Depends on**: None
**Reuses**: Installed `zod` package
**Requirement**: BASE-41, BASE-42, BASE-43

**Done when**:

- [x] Missing or empty required keys throw naming every missing key without echoing values
- [x] Non-positive or non-integer numeric keys throw naming the invalid key
- [x] Valid env returns parsed `EnvConfig` with numeric fields coerced to numbers
- [x] Gate check passes: `yarn test`
- [x] Test count: unit tests pass with no silent deletions

**Tests**: unit
**Gate**: quick

**Commit**: `feat(config): add Zod startup environment validation`

---

#### T2: Wire ConfigModule validation in AppModule and update .env.example

**What**: Configure `ConfigModule.forRoot({ isGlobal: true, validate: validateEnv })` in `src/app.module.ts`, update `src/main.ts` to read `PORT` and `API_CORS_ORIGIN` via `ConfigService`, and document `OTP_TTL_MINUTES` plus the 6 `*_RATE_LIMIT_*` keys in `.env.example`.
**Where**: `src/app.module.ts`, `src/main.ts`, `.env.example`
**Depends on**: T1
**Reuses**: `validateEnv` from T1, existing `ConfigModule`
**Requirement**: BASE-41, BASE-43

**Done when**:

- [x] `AppModule` runs `validateEnv` at startup with `isGlobal: true`
- [x] `main.ts` reads `PORT` and `API_CORS_ORIGIN` from `ConfigService` with no hardcoded port fallback
- [x] `.env.example` lists all 7 new variables with recommended example values
- [x] Gate check passes: `yarn build && yarn typecheck && yarn lint:check`

**Tests**: none
**Gate**: build

**Commit**: `chore(config): wire startup env validation and document new keys`

---

### Phase 2: OTP expiry

#### T3: Add expiresAt column migration and entity field

**What**: Create `src/database/migrations/4-add-otp-expires-at.ts` adding non-null `expiresAt` timestamp column (`DEFAULT CURRENT_TIMESTAMP`), add `expiresAt: Date` to `src/user/entities/one-time-password.entity.ts`, and assert the column exists and is non-null in `test/migrations.e2e-spec.ts`.
**Where**: `src/database/migrations/4-add-otp-expires-at.ts`, `src/user/entities/one-time-password.entity.ts`, `test/migrations.e2e-spec.ts`
**Depends on**: T2
**Reuses**: `src/database/migrations/3-add-last-login-at.ts`
**Requirement**: BASE-32

**Done when**:

- [x] Empty database migration creates `one_time_password.expiresAt` as `timestamp NOT NULL`
- [x] Running migrations twice remains a no-op
- [x] Gate check passes: `yarn test && yarn test:e2e`
- [x] Test count: all existing migration tests plus `expiresAt` assertion pass

**Tests**: e2e
**Gate**: full

**Commit**: `feat(db): add expiresAt column to one_time_password`

---

#### T4: Persist OTP_TTL_MINUTES and reject expired OTPs in AuthService

**What**: Update `AuthService` to inject `ConfigService`, set `expiresAt = now + OTP_TTL_MINUTES * 60_000` in `createTemporaryPassword`, treat `expiresAt <= now` as unavailable in `findTemporaryPassword`, make `deleteTemporaryPassword` idempotent for replacement, and add `findUserForForgotPassword` querying strictly by `{ [property]: value }`. Add unit tests in `src/auth/auth.service.spec.ts` covering TTL calculation and expiry boundary (`expiresAt <= now`).
**Where**: `src/auth/auth.service.ts`, `src/auth/auth.service.spec.ts`
**Depends on**: T3
**Reuses**: Existing `AuthService` repository methods and global `ConfigService`
**Requirement**: BASE-31, BASE-33, BASE-34, BASE-35

**Done when**:

- [x] `createTemporaryPassword` sets `expiresAt` using `OTP_TTL_MINUTES` from `ConfigService`
- [x] `findTemporaryPassword` rejects OTPs with `expiresAt <= now`
- [x] `findUserForForgotPassword` looks up strictly by `property` and `value`
- [x] Gate check passes: `yarn test`
- [x] Test count: new unit tests pass alongside existing unit tests

**Tests**: unit
**Gate**: quick

**Commit**: `feat(auth): enforce OTP TTL and strict forgot-password lookup`

---

### Phase 3: Enumeration-safe auth responses

#### T5: Make login, forgotPassword, and expired OTP handling enumeration-safe

**What**: Update `src/auth/auth.controller.ts` so `login` returns `401` `{ statusCode: 401, message: 'Invalid credentials' }` for missing user, invalid password/OTP, inactive user, and expired OTP (keeping valid OTP active until `changePassword`); `forgotPassword` returns `202` `{ statusCode: 202, message: 'If the account exists, a temporary password has been sent.' }` for existing, missing, inactive, and mailer-failure paths (logging errors server-side via `Logger.error`); `changePassword` returns `401` `{ statusCode: 401, message: 'Invalid credentials' }` when password is wrong and OTP is missing or expired. Update `test/auth.e2e-spec.ts` (including changing the existing `403` assertion to `401`) and add e2e tests covering `BASE-25`–`BASE-35`.
**Where**: `src/auth/auth.controller.ts`, `test/auth.e2e-spec.ts`
**Depends on**: T4
**Reuses**: `AuthService` methods from T4, existing `auth.e2e-spec.ts` harness
**Requirement**: BASE-25, BASE-26, BASE-27, BASE-28, BASE-29, BASE-30, BASE-31, BASE-33, BASE-34, BASE-35

**Done when**:

- [x] Login returns identical `401` `{ statusCode: 401, message: 'Invalid credentials' }` for unknown user, wrong password, inactive user (leaving `lastLoginAt` unchanged), and expired OTP
- [x] `forgotPassword` returns identical `202` generic body with no IDs for existing, missing, inactive, and email-failure cases (creating no OTP for missing/inactive, replacing OTP with fresh TTL for existing)
- [x] Valid non-expired OTP logs in with `200` `{ statusCode: 200, otp: true }`, stays active, and works in `changePassword` which deactivates it
- [x] Expired OTP in `changePassword` returns `401` and leaves password unchanged
- [x] Gate check passes: `yarn test && yarn test:e2e`
- [x] Test count: all auth e2e tests pass

**Tests**: e2e
**Gate**: full

**Commit**: `feat(auth): enforce enumeration-safe responses and OTP expiry`

---

### Phase 4: In-memory per-IP rate limiting

#### T6: Add RateLimitService, decorator, guard, and unit tests

**What**: Create `src/common/rate-limit/rate-limit.service.ts` (in-memory `Map` with lazy expiry pruning, `consume()`, `reset()`), `rate-limit.decorator.ts` (`@RateLimit`), `rate-limit.guard.ts` (reads scope limits from `ConfigService`, keys by `req.ip`, sets `Retry-After` and throws `429`), and `rate-limit.module.ts`. Add unit tests in `src/common/rate-limit/rate-limit.service.spec.ts`.
**Where**: `src/common/rate-limit/rate-limit.service.ts`, `src/common/rate-limit/rate-limit.decorator.ts`, `src/common/rate-limit/rate-limit.guard.ts`, `src/common/rate-limit/rate-limit.module.ts`, `src/common/rate-limit/rate-limit.service.spec.ts`
**Depends on**: T2
**Reuses**: NestJS `SetMetadata` / `Reflector` pattern from `src/auth/roles.guard.ts`
**Requirement**: BASE-36, BASE-37, BASE-38, BASE-39, BASE-40

**Done when**:

- [x] `consume()` enforces `max` per `windowSeconds` per `(bucket, ip)`, computes `retryAfterSeconds >= 1`, and resets after the window expires
- [x] Distinct IPs maintain independent counters
- [x] Guard reads all limits from `ConfigService` and sets `Retry-After` on `429`
- [x] Gate check passes: `yarn test`
- [x] Test count: rate-limit unit tests pass

**Tests**: unit
**Gate**: quick

**Commit**: `feat(rate-limit): add in-memory per-IP rate limiter and guard`

---

#### T7: Wire RateLimitGuard globally and add e2e coverage

**What**: Register `RateLimitModule` and `APP_GUARD` (`RateLimitGuard`) in `src/app.module.ts`, annotate `login` (`@RateLimit('login')`) and `forgotPassword` (`@RateLimit('forgotPassword')`) in `src/auth/auth.controller.ts`, call `rateLimitService.reset()` in `beforeEach` of `test/auth.e2e-spec.ts` and `test/user.e2e-spec.ts`, and create `test/rate-limit.e2e-spec.ts` proving `login`, `forgotPassword`, global limits, `Retry-After`, and distinct-IP isolation via `app.inject({ remoteAddress })`.
**Where**: `src/app.module.ts`, `src/auth/auth.controller.ts`, `test/auth.e2e-spec.ts`, `test/user.e2e-spec.ts`, `test/rate-limit.e2e-spec.ts`
**Depends on**: T5, T6
**Reuses**: `RateLimitService` and `RateLimitGuard` from T6, `createTestApp()`
**Requirement**: BASE-36, BASE-37, BASE-38, BASE-39, BASE-40

**Done when**:

- [x] `login`, `forgotPassword`, and non-auth routes enforce their `.env`-configured per-IP limits
- [x] Exceeding any limit returns `429` with `Retry-After` while a different IP remains allowed
- [x] Existing `auth` and `user` e2e suites remain green without weakening production limits
- [x] Gate check passes: `yarn test && yarn test:e2e`
- [x] Test count: all unit and e2e tests pass

**Tests**: e2e
**Gate**: full

**Commit**: `feat(rate-limit): enforce global and auth endpoint limits`

---

## Checks

**C1** - `POST /auth/login` with an unknown username returns `401` with `{ statusCode: 401, message: "Invalid credentials" }` (BASE-25, AC 1)
Proof: run e2e | ✓ returns 401 Invalid credentials for an unknown username

**C2** - `POST /auth/login` with a wrong password and no valid OTP returns `401` with `{ statusCode: 401, message: "Invalid credentials" }` (BASE-26, AC 2)
Proof: run e2e | ✓ leaves lastLoginAt unchanged on a failed login

**C3** - `POST /auth/login` with an inactive user returns `401` with `{ statusCode: 401, message: "Invalid credentials" }` and leaves `lastLoginAt` unchanged (BASE-27, AC 3)
Proof: run e2e | ✓ returns 401 Invalid credentials for an inactive user without updating lastLoginAt

**C4** - `POST /auth/forgotPassword` for an existing active user returns `202` with generic message and no IDs (BASE-28, AC 4)
Proof: run e2e | ✓ returns generic 202 without IDs for an existing active user

**C5** - `POST /auth/forgotPassword` for a nonexistent user returns `202` with generic message and creates no OTP or email (BASE-29, AC 5)
Proof: run e2e | ✓ returns generic 202 without creating OTP or sending email for a missing user

**C6** - `POST /auth/forgotPassword` logs and returns generic `202` when email delivery fails (BASE-30, AC 6)
Proof: run e2e | ✓ returns generic 202 when sending the OTP email fails

**C7** - `POST /auth/forgotPassword` persists `expiresAt` set to `OTP_TTL_MINUTES` minutes after creation (BASE-31, AC 1)
Proof: run e2e | ✓ persists OTP expiresAt using OTP_TTL_MINUTES

**C8** - Migrations create non-null `one_time_password.expiresAt` timestamp column (BASE-32, AC 2)
Proof: run e2e | ✓ creates the user and one_time_password tables on an empty database

**C9** - `POST /auth/login` rejects an expired active OTP with `401` `{ statusCode: 401, message: "Invalid credentials" }` (BASE-33, AC 3)
Proof: run e2e | ✓ rejects an expired OTP on login with 401

**C10** - `POST /auth/changePassword` rejects an expired active OTP with `401` and leaves password unchanged (BASE-34, AC 4)
Proof: run e2e | ✓ rejects an expired OTP on changePassword with 401 and keeps password unchanged

**C11** - `POST /auth/login` with a non-expired OTP returns `200` with `otp: true`, keeps OTP active until `changePassword` deletes it (BASE-35, AC 5)
Proof: run e2e | ✓ logs in with valid OTP, keeps it active, and deletes it on changePassword

**C12** - Exceeding `LOGIN_RATE_LIMIT_MAX` within `LOGIN_RATE_LIMIT_WINDOW_SECONDS` returns `429` with `Retry-After` (BASE-36, AC 1)
Proof: run e2e | ✓ returns 429 with Retry-After after exceeding login limit

**C13** - Exceeding `FORGOT_PASSWORD_RATE_LIMIT_MAX` within `FORGOT_PASSWORD_RATE_LIMIT_WINDOW_SECONDS` returns `429` with `Retry-After` (BASE-37, AC 2)
Proof: run e2e | ✓ returns 429 with Retry-After after exceeding forgotPassword limit

**C14** - A rate-limited client IP does not block a different client IP (BASE-38, AC 3)
Proof: run e2e | ✓ keeps accepting requests from a different IP while one IP is throttled

**C15** - Requests within `LOGIN_RATE_LIMIT_MAX` on `POST /auth/login` are not rate-limited (BASE-39, AC 4)
Proof: run e2e | ✓ allows login requests within the configured window without 429

**C16** - Exceeding `RATE_LIMIT_GLOBAL_MAX` on a non-auth route returns `429` with `Retry-After` (BASE-40, AC 5)
Proof: run e2e | ✓ returns 429 with Retry-After after exceeding global limit

**C17** - Missing or empty required env vars fail startup validation listing keys without echoing values (BASE-41, AC 1)
Proof: run unit | ✓ throws listing missing keys without exposing values

**C18** - Non-positive or invalid numeric env vars fail startup validation naming the invalid key (BASE-42, AC 2)
Proof: run unit | ✓ throws naming non-positive integer keys

**C19** - Valid env vars pass startup validation and return parsed numeric values (BASE-43, AC 3)
Proof: run unit | ✓ parses a complete valid environment

---

## Handoff

The feature's live state, written as it happens - a compaction gives no warning.

**Settled mid-build:** EMAIL_USER/EMAIL_PASS empty in local `.env` during T3 e2e — user: "(Recommended) Manter EMAIL_USER e EMAIL_PASS obrigatórios em `env.ts` e preencher defaults apenas no helper de teste e2e (`test/support/database.ts`), sem mexer no `.env` real"
**Dispatched:** Verifier at `ad7cd11` (returned: FAIL, 4 findings closed in fix pass)
**Walked:** not walked yet - the feature has no screen

---

## Phase Execution Map

```
Phase 1 → Phase 2 → Phase 3 → Phase 4

Phase 1:  T1 → T2
Phase 2:  T3 → T4
Phase 3:  T5
Phase 4:  T6 → T7
```

Execution is strictly sequential - there is no intra-phase parallelism.
