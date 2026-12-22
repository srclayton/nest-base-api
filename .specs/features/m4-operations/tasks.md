# M4 — Operations Tasks

## Execution Protocol (MANDATORY -- do not skip)

Implement these tasks with the `tlc-spec-driven` skill: **activate it by name and follow its Execute flow and Critical Rules.** Do not search for skill files by filesystem path. The skill is the source of truth for the full flow (per-task cycle, sub-agent delegation, the walk, check_proofs, the Verifier and the screens sub-agent).

**If the skill cannot be activated, STOP and tell the user - do not proceed without it.**

---

**Design**: `.specs/features/m4-operations/design.md`
**Status**: Done
**Approved**: 2026-12-21 - user: "Você está autorizado a iniciar imediatamente o desenvolvimento dos módulos M3 e M4, sem necessidade de aguardar novas confirmações ou autorizações minhas."
**Build**: `yarn build; yarn typecheck; yarn lint:check`
**Run unit**: `yarn test --runInBand --verbose`
**Run e2e**: `yarn test:e2e --runInBand --verbose`

---

## Test Coverage Matrix

> Generated from codebase, project guidelines, and spec - confirm before Execute. Guidelines found: `AGENTS.md` (e2e for behaviour, unit for pure logic), `package.json` Jest config, `.specs/STATE.md` (`AD-007`, `AD-009`).

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| --- | --- | --- | --- | --- |
| Config / validator (`env.ts`) | unit | `LOG_LEVEL` enum validation, `HEALTH_CHECK_TIMEOUT_MS` safe positive int bounds, no secret leakage, valid parse | `src/config/*.spec.ts` | `yarn test` |
| CI workflow config (`.github/workflows/ci.yml`) | unit | Triggers, Node 22, yarn cache, frozen lockfile, `postgres:16-alpine` health check, all `validateEnv` keys + openssl RSA keys, all 5 commands | `src/config/*.spec.ts` | `yarn test` |
| Logging service (`StructuredLoggerService`) | unit | Single-line JSON shape, stdout/stderr routing, `LOG_LEVEL` filtering, recursive case-insensitive secret redaction, circular & `Error` safety | `src/common/logging/*.spec.ts` | `yarn test` |
| Logging interceptor (`LoggingInterceptor`) | unit | `x-request-id` reuse/generation/sanitization, query string stripping, completion `info` JSON, error `error` JSON + rethrow | `src/common/interceptors/logging/*.spec.ts` | `yarn test` |
| Rate-limit guard (`RateLimitGuard` / `@SkipRateLimit`) | unit | Bypass when `@SkipRateLimit()` metadata is set; enforce normally otherwise | `src/common/rate-limit/*.spec.ts` | `yarn test` |
| Health service (`HealthService`) | unit | Liveness payload shape, readiness DB up, DB rejection -> `503` sanitized, DB timeout -> `503` sanitized + timer cleared | `src/health/*.spec.ts` | `yarn test` |
| Health & operations HTTP routes | e2e | `GET /health` `200`, `GET /health/ready` `200`/`503` without secret leak, rate-limit exemption after global `429`, `x-request-id` echo/generation/sanitization, JSON access logs with redacted fields | `test/**/*.e2e-spec.ts` | `yarn test:e2e` |
| Module wiring / bootstrap / `.env.example` / test helper | none | Build gate only | - | build |

## Gate Check Commands

> Generated from codebase - confirm before Execute.

| Gate Level | When to Use | Command |
| --- | --- | --- |
| Quick | Tasks with unit tests only | `yarn test --runInBand` |
| Full | Tasks with e2e/integration tests or final CI task | `yarn test --runInBand && yarn test:e2e --runInBand` |
| Build | Config, module wiring, and bootstrap-only tasks | `yarn build && yarn typecheck && yarn lint:check` |

---

## Execution Plan

Phases are ordered and run sequentially - each phase completes before the next begins, and tasks within a phase execute in order.

### Phase 1: Operational Environment Configuration

```
T1 → T2
```

### Phase 2: Structured Logging & Request Correlation

```
T3 → T4 → T5 → T6
```

### Phase 3: Health Checks & Rate-Limit Exemption

```
T7 → T8 → T9
```

### Phase 4: Continuous Integration Workflow

```
T10
```

---

## Task Breakdown

### Phase 1: Operational Environment Configuration

#### T1: Validate `LOG_LEVEL` and `HEALTH_CHECK_TIMEOUT_MS` in `env.ts`

**What**: Extend `src/config/env.ts` with `LogLevel`, `LOG_LEVEL` (`debug` | `info` | `warn` | `error`), and `HEALTH_CHECK_TIMEOUT_MS` (`positiveInt()`), and add unit tests in `src/config/env.spec.ts`.
**Where**: `src/config/env.ts`, `src/config/env.spec.ts`
**Depends on**: None
**Reuses**: Existing `positiveInt()` helper and `validateEnv()` in `src/config/env.ts`
**Requirement**: OPS-01, OPS-02, OPS-03

**Done when**:

- [x] `LOG_LEVEL` accepts trimmed `debug`, `info`, `warn`, `error` and rejects missing or invalid values naming `LOG_LEVEL` without exposing secret values
- [x] `HEALTH_CHECK_TIMEOUT_MS` accepts safe positive integers and rejects missing, zero, negative, float, non-numeric, or unsafe integers naming `HEALTH_CHECK_TIMEOUT_MS`
- [x] Gate check passes: `yarn test --runInBand`
- [x] Test count: all unit tests in `src/config/env.spec.ts` pass with no silent deletions

**Tests**: unit
**Gate**: quick

**Commit**: `feat(config): validate LOG_LEVEL and HEALTH_CHECK_TIMEOUT_MS`

---

#### T2: Document operational env vars and add e2e defaults

**What**: Add `LOG_LEVEL=info` and `HEALTH_CHECK_TIMEOUT_MS=2000` to `.env.example`, and set fallback defaults in `test/support/database.ts` when unset (matching `EMAIL_USER`/`EMAIL_PASS`).
**Where**: `.env.example`, `test/support/database.ts`
**Depends on**: T1
**Reuses**: `useTestDatabase()` pattern in `test/support/database.ts`
**Requirement**: OPS-03

**Done when**:

- [x] `.env.example` documents `LOG_LEVEL=info` and `HEALTH_CHECK_TIMEOUT_MS=2000`
- [x] `test/support/database.ts` sets `LOG_LEVEL` and `HEALTH_CHECK_TIMEOUT_MS` only when missing from `process.env`
- [x] Gate check passes: `yarn build && yarn typecheck && yarn lint:check`

**Tests**: none
**Gate**: build

**Commit**: `chore(config): document M4 env keys and add e2e defaults`

---

### Phase 2: Structured Logging & Request Correlation

#### T3: Implement `StructuredLoggerService` with unit tests

**What**: Create `src/common/logging/structured-logger.service.ts` implementing NestJS `LoggerService` with single-line JSON output, `stdout`/`stderr` routing, `LOG_LEVEL` filtering, recursive case-insensitive secret redaction, and safe circular/`Error` handling, plus co-located unit tests in `src/common/logging/structured-logger.service.spec.ts`.
**Where**: `src/common/logging/structured-logger.service.ts`, `src/common/logging/structured-logger.service.spec.ts`
**Depends on**: T2
**Reuses**: `LogLevel` from `src/config/env.ts`
**Requirement**: OPS-08, OPS-09, OPS-10, OPS-11

**Done when**:

- [x] Emits single-line JSON with `timestamp`, `level`, `context`, `message`, and metadata (`debug`/`info` to `stdout`, `warn`/`error` to `stderr`)
- [x] Suppresses log entries strictly below the configured `LOG_LEVEL`
- [x] Recursively redacts `password`, `newPassword`, `authorization`, `cookie`, `set-cookie`, `accessToken`, `refreshToken`, `otp`, `token` (case-insensitive) to `"[REDACTED]"` across objects and arrays
- [x] Handles circular references and `Error` instances without throwing
- [x] Gate check passes: `yarn test --runInBand`
- [x] Test count: all unit tests in `src/common/logging/structured-logger.service.spec.ts` pass

**Tests**: unit
**Gate**: quick

**Commit**: `feat(logging): add StructuredLoggerService with secret redaction`

---

#### T4: Refactor `LoggingInterceptor` for correlation IDs and JSON access logs

**What**: Update `src/common/interceptors/logging/logging.interceptor.ts` to inject `StructuredLoggerService`, validate/echo or generate `x-request-id` (`crypto.randomUUID()`), strip query strings from `path`, and emit single-line JSON `info`/`error` access logs, with unit tests in `src/common/interceptors/logging/logging.interceptor.spec.ts`.
**Where**: `src/common/interceptors/logging/logging.interceptor.ts`, `src/common/interceptors/logging/logging.interceptor.spec.ts`
**Depends on**: T3
**Reuses**: `StructuredLoggerService` from T3
**Requirement**: OPS-12, OPS-13, OPS-14, OPS-15

**Done when**:

- [x] Valid trimmed `x-request-id` (`^[A-Za-z0-9_-]{1,128}$`) is echoed on response header and logged
- [x] Missing, array, empty, oversized, or invalid `x-request-id` is replaced with a UUID v4 from `crypto.randomUUID()`
- [x] Completion emits `info` JSON with `requestId`, `method`, query-stripped `path`, `statusCode`, and `durationMs`
- [x] Errors emit `error` JSON with derived `statusCode` (`HttpException.getStatus()` or `500`) and rethrow unchanged
- [x] Gate check passes: `yarn test --runInBand`
- [x] Test count: all unit tests in `src/common/interceptors/logging/logging.interceptor.spec.ts` pass

**Tests**: unit
**Gate**: quick

**Commit**: `feat(logging): add request correlation ID and JSON access logs`

---

#### T5: Create global `LoggerModule`

**What**: Create `@Global()` `src/common/logging/logger.module.ts` providing and exporting `StructuredLoggerService` configured from `ConfigService.getOrThrow<LogLevel>('LOG_LEVEL')`.
**Where**: `src/common/logging/logger.module.ts`
**Depends on**: T4
**Reuses**: `StructuredLoggerService` from T3, `ConfigService`
**Requirement**: OPS-08, OPS-11

**Done when**:

- [x] `LoggerModule` is `@Global()` and exports `StructuredLoggerService` using `ConfigService`
- [x] Gate check passes: `yarn build && yarn typecheck && yarn lint:check`

**Tests**: none
**Gate**: build

**Commit**: `feat(logging): add global LoggerModule`

---

#### T6: Wire `LoggerModule`, `APP_INTERCEPTOR`, and `bufferLogs` bootstrap

**What**: Import `LoggerModule` and provide `LoggingInterceptor` via `APP_INTERCEPTOR` in `src/app.module.ts`, and update `src/main.ts` to bootstrap with `bufferLogs: true` and call `app.useLogger(app.get(StructuredLoggerService))` (removing manual `app.useGlobalInterceptors(new LoggingInterceptor())`).
**Where**: `src/app.module.ts`, `src/main.ts`
**Depends on**: T5
**Reuses**: `LoggerModule`, `StructuredLoggerService`, `LoggingInterceptor`
**Requirement**: OPS-11, OPS-12, OPS-13, OPS-14, OPS-15

**Done when**:

- [x] `AppModule` imports `LoggerModule` and registers `LoggingInterceptor` as `APP_INTERCEPTOR`
- [x] `main.ts` uses `bufferLogs: true` and binds `app.useLogger(app.get(StructuredLoggerService))` without double-registering `LoggingInterceptor`
- [x] Gate check passes: `yarn build && yarn typecheck && yarn lint:check`

**Tests**: none
**Gate**: build

**Commit**: `chore(logging): wire global logger and access interceptor`

---

### Phase 3: Health Checks & Rate-Limit Exemption

#### T7: Add `@SkipRateLimit()` decorator and honor it in `RateLimitGuard`

**What**: Add `SKIP_RATE_LIMIT_KEY` and `SkipRateLimit()` to `src/common/rate-limit/rate-limit.decorator.ts`, check it at the start of `RateLimitGuard.canActivate()` in `src/common/rate-limit/rate-limit.guard.ts`, and add unit tests in `src/common/rate-limit/rate-limit.guard.spec.ts`.
**Where**: `src/common/rate-limit/rate-limit.decorator.ts`, `src/common/rate-limit/rate-limit.guard.ts`, `src/common/rate-limit/rate-limit.guard.spec.ts`
**Depends on**: T6
**Reuses**: Existing `Reflector` metadata pattern in `RateLimitGuard`
**Requirement**: OPS-07

**Done when**:

- [x] Handlers or classes decorated with `@SkipRateLimit()` bypass `RateLimitService.consume` and return `true`
- [x] Non-decorated handlers still enforce global/scoped rate limits unchanged
- [x] Gate check passes: `yarn test --runInBand`
- [x] Test count: all unit tests in `src/common/rate-limit/rate-limit.guard.spec.ts` pass

**Tests**: unit
**Gate**: quick

**Commit**: `feat(rate-limit): add SkipRateLimit decorator for health probes`

---

#### T8: Implement `HealthService` with bounded readiness check and unit tests

**What**: Create `src/health/health.service.ts` providing `getLiveness()` and `checkReadiness()` (`SELECT 1` raced against `HEALTH_CHECK_TIMEOUT_MS` with timer cleanup and sanitized error logging throwing `ServiceUnavailableException`), plus unit tests in `src/health/health.service.spec.ts`.
**Where**: `src/health/health.service.ts`, `src/health/health.service.spec.ts`
**Depends on**: T7
**Reuses**: `StructuredLoggerService`, `ConfigService`, TypeORM `DataSource`
**Requirement**: OPS-04, OPS-05, OPS-06

**Done when**:

- [x] `getLiveness()` returns `{ status: 'ok', uptimeSeconds, timestamp }` with non-negative integer uptime and ISO-8601 timestamp without querying the DB
- [x] `checkReadiness()` returns `{ status: 'ok', checks: { database: 'up' } }` when `SELECT 1` succeeds in time
- [x] `checkReadiness()` clears its timer and throws `ServiceUnavailableException({ status: 'error', checks: { database: 'down' } })` on DB rejection or timeout without logging or returning secrets
- [x] Gate check passes: `yarn test --runInBand`
- [x] Test count: all unit tests in `src/health/health.service.spec.ts` pass

**Tests**: unit
**Gate**: quick

**Commit**: `feat(health): add HealthService with bounded DB readiness check`

---

#### T9: Add `HealthController`, `HealthModule`, wire `AppModule`, and add operations e2e tests

**What**: Create `src/health/health.controller.ts` (`GET /health` and `GET /health/ready` decorated with `@SkipRateLimit()`) and `src/health/health.module.ts`, import `HealthModule` in `src/app.module.ts`, and add `test/operations.e2e-spec.ts` testing health probes, DB failure/timeout `503` without secret leakage, rate-limit exemption after global `429`, `x-request-id` echo/generation/sanitization, and structured JSON access logs with redaction against PostgreSQL (`esquadri_test_m4`).
**Where**: `src/health/health.controller.ts`, `src/health/health.module.ts`, `src/app.module.ts`, `test/operations.e2e-spec.ts`
**Depends on**: T8
**Reuses**: `HealthService`, `SkipRateLimit`, `createTestApp()`, `resetDatabase()`
**Requirement**: OPS-04, OPS-05, OPS-06, OPS-07, OPS-12, OPS-13, OPS-14, OPS-15

**Done when**:

- [x] `GET /health` returns `200` with liveness payload without calling `DataSource.query`
- [x] `GET /health/ready` returns `200` when PostgreSQL responds and `503` without secret leakage on query failure or timeout
- [x] Both endpoints return `200` even after the client IP exceeds `RATE_LIMIT_GLOBAL_MAX` on `GET /`
- [x] Responses echo valid `x-request-id` or replace missing/invalid ones with UUID v4, and emit single-line JSON access logs with query-stripped `path` and redacted secrets
- [x] Gate check passes: `yarn test --runInBand && yarn test:e2e --runInBand`
- [x] Test count: all unit and e2e tests pass against `esquadri_test_m4`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(health): expose health endpoints and verify operations e2e`

---

### Phase 4: Continuous Integration Workflow

#### T10: Add GitHub Actions CI workflow and structural validation test

**What**: Create `.github/workflows/ci.yml` targeting Node.js 22, Yarn cache + `--frozen-lockfile`, `postgres:16-alpine` service container with `pg_isready` health check, explicit non-secret CI env vars including `LOG_LEVEL`, `HEALTH_CHECK_TIMEOUT_MS`, and ephemeral `openssl` RS256 key generation, running `yarn build`, `yarn typecheck`, `yarn lint:check`, `yarn test --runInBand`, and `yarn test:e2e --runInBand`; add structural unit test `src/config/ci-workflow.spec.ts`.
**Where**: `.github/workflows/ci.yml`, `src/config/ci-workflow.spec.ts`
**Depends on**: T9
**Reuses**: Repo scripts in `package.json`, required keys in `src/config/env.ts`
**Requirement**: OPS-16, OPS-17, OPS-18, OPS-19

**Done when**:

- [x] Triggers on `push` and `pull_request` for `main` and `development`
- [x] Configures Node.js 22 with Yarn cache, `yarn install --frozen-lockfile`, and `postgres:16-alpine` with `pg_isready` health check
- [x] Sets all non-secret `validateEnv` env vars (including `LOG_LEVEL` and `HEALTH_CHECK_TIMEOUT_MS`) and generates ephemeral RS256 JWT keys via `openssl`
- [x] Runs `yarn build`, `yarn typecheck`, `yarn lint:check`, `yarn test --runInBand`, and `yarn test:e2e --runInBand`
- [x] Gate check passes: `yarn test --runInBand && yarn test:e2e --runInBand`
- [x] Test count: all unit and e2e tests pass

**Tests**: unit
**Gate**: full

**Commit**: `ci: add GitHub Actions workflow for build, lint, and tests`

---

## Checks

**C1** - Missing or invalid `LOG_LEVEL` throws naming `LOG_LEVEL` without exposing secret values (OPS-01, AC 1)
Proof: run unit | ✓ rejects missing or invalid LOG_LEVEL without exposing secrets

**C2** - Missing, zero, negative, non-integer, or unsafe `HEALTH_CHECK_TIMEOUT_MS` throws naming `HEALTH_CHECK_TIMEOUT_MS` (OPS-02, AC 2)
Proof: run unit | ✓ rejects invalid HEALTH_CHECK_TIMEOUT_MS values

**C3** - Valid `LOG_LEVEL` and `HEALTH_CHECK_TIMEOUT_MS` parse into `EnvConfig` with numeric coercion (OPS-03, AC 3)
Proof: run unit | ✓ parses valid LOG_LEVEL and HEALTH_CHECK_TIMEOUT_MS

**C4** - `GET /health` returns `200` with `{ status: "ok", uptimeSeconds, timestamp }` without querying PostgreSQL (OPS-04, AC 1)
Proof: run e2e | ✓ GET /health returns 200 liveness payload without querying the database

**C5** - `GET /health/ready` returns `200` with `{ status: "ok", checks: { database: "up" } }` when PostgreSQL responds within timeout (OPS-05, AC 2)
Proof: run e2e | ✓ GET /health/ready returns 200 when database responds

**C6** - `GET /health/ready` returns `503` with `{ status: "error", checks: { database: "down" } }` without leaking secrets on DB failure or timeout (OPS-06, AC 3)
Proof: run e2e | ✓ GET /health/ready returns 503 without leaking secrets on database failure or timeout

**C7** - `GET /health` and `GET /health/ready` remain `200` after the client IP exhausts `RATE_LIMIT_GLOBAL_MAX` (OPS-07, AC 4)
Proof: run e2e | ✓ exempts health endpoints from global rate limiting

**C8** - `StructuredLoggerService` emits single-line JSON with `timestamp`, `level`, `context`, `message` routing `debug`/`info` to `stdout` and `warn`/`error` to `stderr` (OPS-08, AC 1)
Proof: run unit | ✓ emits single-line JSON to stdout and stderr by level

**C9** - `StructuredLoggerService` suppresses log entries strictly below the configured `LOG_LEVEL` (OPS-09, AC 2)
Proof: run unit | ✓ filters log entries strictly below configured LOG_LEVEL

**C10** - `StructuredLoggerService` recursively redacts sensitive keys (case-insensitive) to `"[REDACTED]"` in nested objects and arrays (OPS-10, AC 3)
Proof: run unit | ✓ recursively redacts sensitive keys across objects and arrays

**C11** - `StructuredLoggerService` safely serializes circular references and `Error` instances without throwing (OPS-11, AC 4)
Proof: run unit | ✓ serializes circular references and Error instances safely

**C12** - Valid incoming `x-request-id` header is reused on response header and access log entry (OPS-12, AC 1)
Proof: run e2e | ✓ echoes a valid x-request-id header and includes it in the access log

**C13** - Missing or invalid/oversized `x-request-id` header is replaced with a generated UUID v4 (OPS-13, AC 2)
Proof: run e2e | ✓ generates a UUID v4 when x-request-id is missing or invalid

**C14** - Successful HTTP request emits `info` JSON access log with `requestId`, `method`, query-stripped `path`, `statusCode`, and `durationMs` (OPS-14, AC 3)
Proof: run e2e | ✓ logs structured info JSON access entry with query-stripped path

**C15** - Failed HTTP request emits `error` JSON access log with derived `statusCode` (`HttpException` or `500`) and rethrows unchanged (OPS-15, AC 4)
Proof: run unit | ✓ logs structured error JSON with derived statusCode and rethrows

**C16** - `.github/workflows/ci.yml` triggers on `push` and `pull_request` for `main` and `development` (OPS-16, AC 1)
Proof: run unit | ✓ configures push and pull_request triggers for main and development

**C17** - `.github/workflows/ci.yml` uses Node.js 22, Yarn cache, `--frozen-lockfile`, and `postgres:16-alpine` with `pg_isready` health check (OPS-17, AC 2)
Proof: run unit | ✓ configures Node 22, yarn frozen lockfile, and postgres 16 health check

**C18** - `.github/workflows/ci.yml` defines all required non-secret `validateEnv` env vars and generates ephemeral RS256 keys via `openssl` (OPS-18, AC 3)
Proof: run unit | ✓ sets required non-secret CI env vars and generates ephemeral RS256 keys

**C19** - `.github/workflows/ci.yml` runs `yarn build`, `yarn typecheck`, `yarn lint:check`, `yarn test --runInBand`, and `yarn test:e2e --runInBand` (OPS-19, AC 4)
Proof: run unit | ✓ runs build, typecheck, lint:check, unit, and e2e commands

---

## Handoff

The feature's live state, written as it happens - a compaction gives no warning.

**Settled mid-build:** none
**Dispatched:** M4 Batch Worker 1 (T1-T6) returned (Phases 1-2 complete); M4 Batch Worker 2 (T7-T10) returned (Phases 3-4 complete)
**Walked:** not walked yet - the feature has no screen

---

## Phase Execution Map

```
Phase 1 → Phase 2 → Phase 3 → Phase 4

Phase 1:  T1 → T2
Phase 2:  T3 → T4 → T5 → T6
Phase 3:  T7 → T8 → T9
Phase 4:  T10
```

Execution is strictly sequential - there is no intra-phase parallelism.

---

## Task Granularity Check

| Task | Scope | Status |
| --- | --- | --- |
| T1: Validate `LOG_LEVEL` and `HEALTH_CHECK_TIMEOUT_MS` | 1 module + unit test | ✅ Granular |
| T2: Document env vars & add e2e defaults | 2 config files | ✅ Granular |
| T3: `StructuredLoggerService` | 1 service + unit test | ✅ Granular |
| T4: `LoggingInterceptor` | 1 interceptor + unit test | ✅ Granular |
| T5: `LoggerModule` | 1 module | ✅ Granular |
| T6: Wire logger & `APP_INTERCEPTOR` | `app.module.ts` + `main.ts` | ✅ Granular |
| T7: `@SkipRateLimit()` + `RateLimitGuard` | 1 decorator/guard + unit test | ✅ Granular |
| T8: `HealthService` | 1 service + unit test | ✅ Granular |
| T9: `HealthController`, `HealthModule`, wiring + e2e | 1 endpoint group + e2e | ✅ Granular |
| T10: `.github/workflows/ci.yml` + structural test | 1 workflow + unit test | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Task | Depends On (task body) | Diagram Shows | Status |
| --- | --- | --- | --- |
| T1 | None | Phase 1 start | ✅ Match |
| T2 | T1 | T1 → T2 | ✅ Match |
| T3 | T2 | Phase 2 start (after Phase 1) | ✅ Match |
| T4 | T3 | T3 → T4 | ✅ Match |
| T5 | T4 | T4 → T5 | ✅ Match |
| T6 | T5 | T5 → T6 | ✅ Match |
| T7 | T6 | Phase 3 start (after Phase 2) | ✅ Match |
| T8 | T7 | T7 → T8 | ✅ Match |
| T9 | T8 | T8 → T9 | ✅ Match |
| T10 | T9 | Phase 4 start (after Phase 3) | ✅ Match |

---

## Test Co-location Validation

| Task | Code Layer Created/Modified | Matrix Requires | Task Says | Status |
| --- | --- | --- | --- | --- |
| T1 | Config / validator (`env.ts`) | unit | unit | ✅ OK |
| T2 | `.env.example` / test helper | none | none | ✅ OK |
| T3 | Logging service (`StructuredLoggerService`) | unit | unit | ✅ OK |
| T4 | Logging interceptor (`LoggingInterceptor`) | unit | unit | ✅ OK |
| T5 | Module wiring (`LoggerModule`) | none | none | ✅ OK |
| T6 | Module wiring / bootstrap (`app.module.ts`, `main.ts`) | none | none | ✅ OK |
| T7 | Rate-limit guard (`RateLimitGuard` / `@SkipRateLimit`) | unit | unit | ✅ OK |
| T8 | Health service (`HealthService`) | unit | unit | ✅ OK |
| T9 | Health & operations HTTP routes | e2e | e2e | ✅ OK |
| T10 | CI workflow config (`.github/workflows/ci.yml`) | unit | unit | ✅ OK |
