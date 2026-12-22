# M5a — Log Integrity & Request Context Tasks

## Execution Protocol (MANDATORY -- do not skip)

Implement these tasks with the `tlc-spec-driven` skill: **activate it by name and follow its Execute flow and Critical Rules.** Do not search for skill files by filesystem path. The skill is the source of truth for the full flow (per-task cycle, sub-agent delegation, the walk, check_proofs, the Verifier and the screens sub-agent).

**If the skill cannot be activated, STOP and tell the user - do not proceed without it.**

---

**Design**: `.specs/features/m5a-log-integrity-and-context/design.md`
**Status**: Approved
**Approved**: 2026-12-21 - user: "Pode iniciar, seguindo o /tlc-spec-driven . Siga a mesma premissa anterior, você é o orquestrador e deve realizar a task inteira utilizando sub-agents."
**Build**: `yarn build; yarn typecheck; yarn lint:check`
**Run unit**: `yarn test --runInBand --verbose`
**Run e2e**: `yarn test:e2e --runInBand --verbose`

---

## Test Coverage Matrix

> Generated from codebase, project guidelines, and spec - confirm before Execute. Guidelines found: `AGENTS.md` (e2e for behaviour, unit for pure logic), `package.json` Jest config, `.specs/STATE.md` (`AD-007`, `AD-009`, `AD-011`).

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| --- | --- | --- | --- | --- |
| Config / validator (`env.ts`) | unit | `SERVICE_NAME`, `NODE_ENV`, `TRUST_PROXY`, `DB_LOGGING` valid parse, bounds/enum rejection, no secret leakage | `src/config/*.spec.ts` | `yarn test --runInBand` |
| CI workflow (`.github/workflows/ci.yml`) | unit | All required `validateEnv` keys including `SERVICE_NAME`, `NODE_ENV`, `TRUST_PROXY`, `DB_LOGGING` | `src/config/*.spec.ts` | `yarn test --runInBand` |
| Request context (`RequestContextService`) | unit | `runWithContext`, `getContext`, `setActor`, async isolation across concurrent promises, no-op outside context | `src/common/logging/*.spec.ts` | `yarn test --runInBand` |
| Structured logger (`StructuredLoggerService`) | unit | Envelope fields (`service`, `environment`, `category`, `event`, `outcome`), ALS enrichment, distinct `fatal` to `stderr`, `BigInt` serialization, all 18 `SENSITIVE_KEYS`, `audit()` helper, circular & `Error` safety | `src/common/logging/*.spec.ts` | `yarn test --runInBand` |
| TypeORM NDJSON logger (`TypeOrmNdjsonLogger`) | unit | All 6 TypeORM `Logger` methods, `DB_LOGGING` gating, single-line NDJSON, `parameter_count` with zero raw params | `src/database/*.spec.ts` | `yarn test --runInBand` |
| Request logging hooks (`request-logging.hooks.ts`) | unit | `resolveCorrelationId`, `resolveOrigin`, `onRequest` header echoing & ALS binding, `onResponse` single line for `200`/`401`/`403`/`429`/`500`, monotonic `duration_ms >= 0`, M4 aliases | `src/common/logging/*.spec.ts` | `yarn test --runInBand` |
| Auth guard (`AuthGuard`) | unit | Local `request` concurrency safety, PII-minimal `setActor` on active user, no `setActor` on rejection | `src/auth/*.spec.ts` | `yarn test --runInBand` |
| Exception filters (`Jwt`, `Zod`, `TypeOrm`) | unit | Concurrent invocations without mutable state leakage, query-string stripping, single-line structured JSON via `StructuredLoggerService`, preserved HTTP exceptions | `src/common/filters/**/*.spec.ts` | `yarn test --runInBand` |
| Audit emitters (`AuthController`, `UserService`) | unit | All 7 audit events (`auth.login` success/failure, `auth.forgot_password_requested`, `auth.password_changed`, `user.created`, `user.role_changed`, `user.deleted`), enumeration safety (`AD-004`), zero secrets/PII | `src/auth/*.spec.ts`, `src/user/*.spec.ts` | `yarn test --runInBand` |
| Full HTTP observability pipeline | e2e | Zero plain-text SQL/NDJSON integrity, `x-request-id`/`x-correlation-id`/`origin`/`ip` (`trustProxy: false` vs `true`), `401`/`403`/`429` single access log, monotonic `duration_ms >= 0`, concurrent `AuthGuard`, filter structured JSON, all 7 audit events | `test/**/*.e2e-spec.ts` | `yarn test:e2e --runInBand` |
| Module wiring / bootstrap / `.env.example` / static data-source | none | Build gate only | - | build |

## Gate Check Commands

> Generated from codebase - confirm before Execute.

| Gate Level | When to Use | Command |
| --- | --- | --- |
| Quick | Tasks with unit tests only | `yarn test --runInBand` |
| Full | Tasks with e2e/integration tests | `yarn test --runInBand && yarn test:e2e --runInBand` |
| Build | Config, module wiring, `.env.example`, and bootstrap-only tasks | `yarn build && yarn typecheck && yarn lint:check` |

---

## Execution Plan

Phases are ordered and run sequentially - each phase completes before the next begins, and tasks within a phase execute in order.

### Phase 1: Operational Environment Configuration & Request Context

```
T1 → T2 → T3 → T4 → T5
```

### Phase 2: Hardened Logger & TypeORM NDJSON Adapter

```
T6 → T7 → T8 → T9 → T10
```

### Phase 3: Fastify Lifecycle Hooks, Guard & Filter Fixes

```
T11 → T12 → T13 → T14 → T15 → T16 → T17
```

### Phase 4: Audit Events & End-to-End Verification

```
T18 → T19 → T20
```

---

## Task Breakdown

### Phase 1: Operational Environment Configuration & Request Context

#### T1: Validate `SERVICE_NAME`, `NODE_ENV`, `TRUST_PROXY`, and `DB_LOGGING` in `env.ts`

**What**: Extend `src/config/env.ts` with `NODE_ENVS`, `TYPEORM_LOG_LEVELS`, `parseDbLogging`, and schema validation for `SERVICE_NAME`, `NODE_ENV`, `TRUST_PROXY`, and `DB_LOGGING`, and add unit tests in `src/config/env.spec.ts`.
**Where**: `src/config/env.ts`, `src/config/env.spec.ts`
**Depends on**: None
**Reuses**: Existing `nonEmptyString()` and `validateEnv()` in `src/config/env.ts`
**Requirement**: OBS-01, OBS-02

**Done when**:

- [x] `SERVICE_NAME` accepts non-empty trimmed strings and rejects missing/empty/whitespace naming `SERVICE_NAME`
- [x] `NODE_ENV` accepts trimmed `development`, `test`, `production` and rejects all other values naming `NODE_ENV`
- [x] `TRUST_PROXY` parses trimmed `'true'`/`'false'` to boolean and rejects missing or other values (`'1'`, `'0'`, `'yes'`, `'TRUE'`) naming `TRUST_PROXY`
- [x] `DB_LOGGING` parses trimmed `'false'`/`'none'` to `false` or deduplicated comma-separated valid TypeORM levels (`query,error,schema,warn,info,log,migration`), rejecting missing, empty, unknown tokens, or mixed `false`/`none` with levels
- [x] Validation errors never expose secret env values
- [x] Gate check passes: `yarn test --runInBand`
- [x] Test count: all existing `env.spec.ts` tests plus new M5a tests pass with zero deletions

**Tests**: unit
**Gate**: quick

**Commit**: `feat(config): validate SERVICE_NAME, NODE_ENV, TRUST_PROXY, and DB_LOGGING`

---

#### T2: Document new M5a environment variables in `.env.example`

**What**: Add `SERVICE_NAME`, `NODE_ENV`, `TRUST_PROXY`, and `DB_LOGGING` entries with sensible example values to `.env.example`.
**Where**: `.env.example`
**Depends on**: T1
**Reuses**: Existing `.env.example` formatting and comments
**Requirement**: OBS-01, OBS-02

**Done when**:

- [x] `.env.example` contains `SERVICE_NAME=nest-base-api`, `NODE_ENV=development`, `TRUST_PROXY=false`, and `DB_LOGGING=error,warn`
- [x] Gate check passes: `yarn build && yarn typecheck && yarn lint:check`

**Tests**: none
**Gate**: build

**Commit**: `docs(env): document SERVICE_NAME, NODE_ENV, TRUST_PROXY, and DB_LOGGING`

---

#### T3: Add safe M5a env defaults to `test/support/database.ts`

**What**: Set default values for `SERVICE_NAME`, `NODE_ENV`, `TRUST_PROXY`, and `DB_LOGGING` in `useTestDatabase()` inside `test/support/database.ts` so e2e tests satisfy `validateEnv`.
**Where**: `test/support/database.ts`
**Depends on**: T2
**Reuses**: Existing `if (!process.env.X?.trim())` pattern in `useTestDatabase()`
**Requirement**: OBS-01, OBS-02

**Done when**:

- [x] `useTestDatabase()` sets `SERVICE_NAME=nest-base-api`, `NODE_ENV=test`, `TRUST_PROXY=false`, `DB_LOGGING=false` when unset
- [x] Gate check passes: `yarn build && yarn typecheck && yarn lint:check`

**Tests**: none
**Gate**: build

**Commit**: `test(support): add M5a env defaults in useTestDatabase`

---

#### T4: Add M5a env vars to `.github/workflows/ci.yml` and `ci-workflow.spec.ts`

**What**: Add `SERVICE_NAME`, `NODE_ENV`, `TRUST_PROXY`, and `DB_LOGGING` to the CI workflow `env:` block and assert all four in `src/config/ci-workflow.spec.ts`.
**Where**: `.github/workflows/ci.yml`, `src/config/ci-workflow.spec.ts`
**Depends on**: T3
**Reuses**: Existing `STATIC_REQUIRED_ENV_KEYS` list in `src/config/ci-workflow.spec.ts`
**Requirement**: OBS-01, OBS-02

**Done when**:

- [x] `.github/workflows/ci.yml` defines `SERVICE_NAME`, `NODE_ENV`, `TRUST_PROXY`, and `DB_LOGGING`
- [x] `src/config/ci-workflow.spec.ts` asserts presence of all four keys
- [x] Gate check passes: `yarn test --runInBand`
- [x] Test count: all tests in `ci-workflow.spec.ts` pass with zero deletions

**Tests**: unit
**Gate**: quick

**Commit**: `ci(workflow): add SERVICE_NAME, NODE_ENV, TRUST_PROXY, and DB_LOGGING`

---

#### T5: Create `RequestContextService` backed by `AsyncLocalStorage`

**What**: Create `src/common/logging/request-context.service.ts` exporting `Actor`, `RequestContext`, and `RequestContextService` (`runWithContext`, `getContext`, `setActor`), with unit tests in `src/common/logging/request-context.service.spec.ts`.
**Where**: `src/common/logging/request-context.service.ts`, `src/common/logging/request-context.service.spec.ts`
**Depends on**: T4
**Reuses**: Node built-in `node:async_hooks` (`AsyncLocalStorage`)
**Requirement**: OBS-06

**Done when**:

- [x] `runWithContext(ctx, fn)` binds context across nested async calls and isolates overlapping concurrent executions
- [x] `getContext()` returns `undefined` outside any active context
- [x] `setActor(actor)` mutates only the active context's `actor` and is a safe no-op outside any context
- [x] `Actor` union supports `{ type: 'anonymous' }`, `{ type: 'system', id }`, and `{ type: 'user', id, role, auth_method: 'jwt_cookie' }` with no PII fields (`username`, `name`, `email`)
- [x] Gate check passes: `yarn test --runInBand`
- [x] Test count: all new tests in `request-context.service.spec.ts` pass

**Tests**: unit
**Gate**: quick

**Commit**: `feat(logging): add AsyncLocalStorage RequestContextService`

---

### Phase 2: Hardened Logger & TypeORM NDJSON Adapter

#### T6: Harden `StructuredLoggerService` (context, `fatal`, `BigInt`, redaction, `audit`)

**What**: Update `src/common/logging/structured-logger.service.ts` to emit `service`, `environment`, `category` (default `'operational'`), optional `event`/`outcome`, active `RequestContextService` fields, distinct `level: 'fatal'` on `stderr`, `BigInt`-safe JSON serialization, expanded 18-key `SENSITIVE_KEYS`, and `audit()` helper; update `src/common/logging/structured-logger.service.spec.ts` (including updating the intentional `fatal` assertion from `'error'` to `'fatal'`).
**Where**: `src/common/logging/structured-logger.service.ts`, `src/common/logging/structured-logger.service.spec.ts`
**Depends on**: T5
**Reuses**: Existing `redactSensitive`, `normalizeContextAndMeta`, `RequestContextService`
**Requirement**: OBS-04, OBS-05

**Done when**:

- [x] Every emitted line includes `timestamp`, `level`, `service`, `environment`, `category` (default `'operational'`), `context`, and `message`, preserving `event` and `outcome` from `meta`
- [x] Active `RequestContextService` attaches `request_id`, `correlation_id`, `origin`, `ip`, `actor`, and overrides `service`/`environment`
- [x] `fatal()` emits `level: 'fatal'` to `stderr` regardless of configured `LOG_LEVEL`
- [x] `BigInt` values at any depth serialize as decimal strings without throwing
- [x] All 18 `SENSITIVE_KEYS` redact recursively and case-insensitively to `'[REDACTED]'`
- [x] `audit(event, outcome, context, meta)` emits `info` (success) or `warn` (failure) with `category: 'audit'`, `event`, and `outcome`
- [x] Reserved keys (`timestamp`, `level`, `context`, `message`, `service`, `environment`) cannot be overwritten by `meta`
- [x] Gate check passes: `yarn test --runInBand`
- [x] Test count: all tests in `structured-logger.service.spec.ts` pass (fatal assertion intentionally updated to `'fatal'`)

**Tests**: unit
**Gate**: quick

**Commit**: `feat(logging): harden StructuredLoggerService with context, fatal, BigInt, and redaction`

---

#### T7: Wire `RequestContextService` and env defaults in `LoggerModule`

**What**: Provide and export `RequestContextService` from `@Global() LoggerModule` and pass `SERVICE_NAME`, `NODE_ENV`, and `RequestContextService` into `StructuredLoggerService`.
**Where**: `src/common/logging/logger.module.ts`
**Depends on**: T6
**Reuses**: Existing `ConfigService` factory provider in `src/common/logging/logger.module.ts`
**Requirement**: OBS-04, OBS-06

**Done when**:

- [x] `LoggerModule` exports both `RequestContextService` and `StructuredLoggerService`
- [x] `StructuredLoggerService` receives `LOG_LEVEL`, `RequestContextService`, `{ service: SERVICE_NAME, environment: NODE_ENV }`
- [x] Gate check passes: `yarn build && yarn typecheck && yarn lint:check`

**Tests**: none
**Gate**: build

**Commit**: `feat(logging): wire RequestContextService and service metadata in LoggerModule`

---

#### T8: Create `TypeOrmNdjsonLogger` adapter

**What**: Implement `TypeOrmNdjsonLogger implements Logger` in `src/database/typeorm-ndjson.logger.ts` routing all 6 TypeORM logger methods through `StructuredLoggerService` as single-line NDJSON controlled by `DB_LOGGING`, with unit tests in `src/database/typeorm-ndjson.logger.spec.ts`.
**Where**: `src/database/typeorm-ndjson.logger.ts`, `src/database/typeorm-ndjson.logger.spec.ts`
**Depends on**: T7
**Reuses**: `StructuredLoggerService`, `TypeOrmLogLevel`
**Requirement**: OBS-03

**Done when**:

- [x] Implements `logQuery`, `logQueryError`, `logQuerySlow`, `logSchemaBuild`, `logMigration`, and `log`
- [x] Respects enabled `DB_LOGGING` levels (`false` suppresses gated methods; `logQuerySlow` emits at `warn` with `duration_ms`)
- [x] Omits raw bind parameter values and emits only `parameter_count`
- [x] Emits single-line NDJSON with `category: 'operational'` and `context: 'TypeORM'`
- [x] Gate check passes: `yarn test --runInBand`
- [x] Test count: all new tests in `typeorm-ndjson.logger.spec.ts` pass

**Tests**: unit
**Gate**: quick

**Commit**: `feat(database): add TypeOrmNdjsonLogger adapter`

---

#### T9: Replace `logging: true` in `src/database/data-source.ts`

**What**: Replace `logging: true` in `AppDataSource` with `dbLogging` parsed from `process.env.DB_LOGGING` (defaulting to `false` when unset) and `logger: new TypeOrmNdjsonLogger(...)`.
**Where**: `src/database/data-source.ts`
**Depends on**: T8
**Reuses**: `parseDbLogging` from `src/config/env.ts`, `StructuredLoggerService`, `TypeOrmNdjsonLogger`
**Requirement**: OBS-03

**Done when**:

- [x] `src/database/data-source.ts` contains no `logging: true`
- [x] `AppDataSource` configures `logging: dbLogging` and `logger: new TypeOrmNdjsonLogger(...)`
- [x] When `process.env.DB_LOGGING` is unset, `AppDataSource` defaults safely to `false`
- [x] Gate check passes: `yarn build && yarn typecheck && yarn lint:check`

**Tests**: none
**Gate**: build

**Commit**: `feat(database): replace logging: true with TypeOrmNdjsonLogger in AppDataSource`

---

#### T10: Switch `AppModule` to `TypeOrmModule.forRootAsync` and remove duplicate `APP_INTERCEPTOR`

**What**: Update `src/app.module.ts` to configure `TypeOrmModule.forRootAsync` injecting `ConfigService` and `StructuredLoggerService` with `TypeOrmNdjsonLogger`, and remove `APP_INTERCEPTOR` (`LoggingInterceptor`) so Fastify hooks own access logging exclusively.
**Where**: `src/app.module.ts`
**Depends on**: T9
**Reuses**: `AppDataSource.options`, `StructuredLoggerService`, `TypeOrmNdjsonLogger`
**Requirement**: OBS-03, OBS-07

**Done when**:

- [x] `TypeOrmModule.forRootAsync` uses `DB_LOGGING` from `ConfigService` and the DI-managed `StructuredLoggerService`
- [x] `LoggingInterceptor` is no longer registered as `APP_INTERCEPTOR` in `AppModule`
- [x] Gate check passes: `yarn build && yarn typecheck && yarn lint:check`

**Tests**: none
**Gate**: build

**Commit**: `feat(app): wire async TypeORM NDJSON logger and drop duplicate LoggingInterceptor`

---

### Phase 3: Fastify Lifecycle Hooks, Guard & Filter Fixes

#### T11: Create Fastify `onRequest`/`onResponse` request logging hooks

**What**: Create `src/common/logging/request-logging.hooks.ts` exporting `resolveCorrelationId`, `resolveOrigin`, and `registerRequestLoggingHooks` (using `process.hrtime.bigint()` in a `WeakMap` and `RequestContextService.runWithContext`), with unit tests in `src/common/logging/request-logging.hooks.spec.ts`.
**Where**: `src/common/logging/request-logging.hooks.ts`, `src/common/logging/request-logging.hooks.spec.ts`
**Depends on**: T10
**Reuses**: `resolveRequestId` and `stripQueryString` from `src/common/interceptors/logging/logging.interceptor.ts`
**Requirement**: OBS-06, OBS-07

**Done when**:

- [x] `onRequest` resolves/validates `x-request-id` and `x-correlation-id` (`^[A-Za-z0-9_-]{1,128}$`, trimming whitespace, fallback to UUID v4 / `request_id`), sets both response headers, records `process.hrtime.bigint()`, and runs request inside `RequestContextService` with `actor: { type: 'anonymous' }`
- [x] `onResponse` emits one access log line with `duration_ms >= 0`, query-stripped `path`, canonical fields (`request_id`, `correlation_id`, `method`, `path`, `status_code`, `duration_ms`, `origin`, `ip`, `actor`, `outcome`), and M4 aliases (`requestId`, `statusCode`, `durationMs`)
- [x] Access log routes `< 400` to `info` (`stdout`), `400..499` to `warn` (`stderr`), `>= 500` to `error` (`stderr`)
- [x] `resolveOrigin` returns `null` for missing, empty/whitespace, or array values
- [x] Gate check passes: `yarn test --runInBand`
- [x] Test count: all new tests in `request-logging.hooks.spec.ts` pass

**Tests**: unit
**Gate**: quick

**Commit**: `feat(logging): add Fastify onRequest/onResponse hooks with monotonic duration`

---

#### T12: Fix `AuthGuard` singleton race and bind PII-minimal actor

**What**: Remove mutable `private request: FastifyRequest` from `src/auth/auth.guard.ts`, use a local `request` inside `canActivate`, inject optional `RequestContextService`, and call `setActor({ type: 'user', id: access.id, role: access.role, auth_method: 'jwt_cookie' })` on success; expand `src/auth/auth.guard.spec.ts` with concurrency and PII-minimal actor tests.
**Where**: `src/auth/auth.guard.ts`, `src/auth/auth.guard.spec.ts`
**Depends on**: T11
**Reuses**: Existing `AuthGuard` JWT verification and `UserService.findAccessById()`
**Requirement**: OBS-06, OBS-08

**Done when**:

- [x] No instance property `request` remains on `AuthGuard`
- [x] Overlapping async `canActivate` calls preserve each request's own `request.user` and `AsyncLocalStorage` actor
- [x] Active user calls `setActor` with exact keys `{ type: 'user', id, role, auth_method: 'jwt_cookie' }` (no `username`, `name`, `email`)
- [x] Rejected calls (missing token, absent user, inactive user) never call `setActor`
- [x] Gate check passes: `yarn test --runInBand`
- [x] Test count: all existing `auth.guard.spec.ts` tests plus new concurrency & actor tests pass

**Tests**: unit
**Gate**: quick

**Commit**: `fix(auth): remove AuthGuard singleton request state and bind PII-minimal actor`

---

#### T13: Make `JwtExceptionsFilter` stateless with structured query-stripped logging

**What**: Remove `private msg: string` from `src/common/filters/jwt-exceptions/jwt-exceptions.filter.ts`, inject `StructuredLoggerService`, strip query strings with `stripQueryString`, emit single-line JSON `warn` logs, and add unit tests in `src/common/filters/jwt-exceptions/jwt-exceptions.filter.spec.ts`.
**Where**: `src/common/filters/jwt-exceptions/jwt-exceptions.filter.ts`, `src/common/filters/jwt-exceptions/jwt-exceptions.filter.spec.ts`
**Depends on**: T12
**Reuses**: `StructuredLoggerService`, `stripQueryString`
**Requirement**: OBS-09

**Done when**:

- [x] No mutable `msg` field exists on `JwtExceptionsFilter`
- [x] Emits single-line JSON `warn` with `category: 'operational'`, `event: 'auth.jwt_error'`, `outcome: 'failure'`, `status_code: 403`, and query-stripped `path`
- [x] Still throws `ForbiddenException(exception.message)`
- [x] Gate check passes: `yarn test --runInBand`
- [x] Test count: all new tests in `jwt-exceptions.filter.spec.ts` pass

**Tests**: unit
**Gate**: quick

**Commit**: `fix(filters): make JwtExceptionsFilter stateless and emit structured JSON`

---

#### T14: Make `ZodExceptionsFilter` stateless with structured query-stripped logging

**What**: Remove `msg: string` from `src/common/filters/zod-exceptions/zod-exceptions.filter.ts`, handle empty `exception.errors` safely, inject `StructuredLoggerService`, strip query strings, emit single-line JSON `warn` logs, and add unit tests in `src/common/filters/zod-exceptions/zod-exceptions.filter.spec.ts`.
**Where**: `src/common/filters/zod-exceptions/zod-exceptions.filter.ts`, `src/common/filters/zod-exceptions/zod-exceptions.filter.spec.ts`
**Depends on**: T13
**Reuses**: `StructuredLoggerService`, `stripQueryString`
**Requirement**: OBS-09

**Done when**:

- [x] No mutable `msg` field exists on `ZodExceptionsFilter`
- [x] Empty `exception.errors` falls back safely to `'Validation failed'` without throwing `TypeError`
- [x] Emits single-line JSON `warn` with `category: 'operational'`, `event: 'http.validation_error'`, `outcome: 'failure'`, `status_code: 422`, and query-stripped `path`
- [x] Still throws `UnprocessableEntityException(message)`
- [x] Gate check passes: `yarn test --runInBand`
- [x] Test count: all new tests in `zod-exceptions.filter.spec.ts` pass

**Tests**: unit
**Gate**: quick

**Commit**: `fix(filters): make ZodExceptionsFilter stateless and emit structured JSON`

---

#### T15: Make `TypeOrmExceptionsFilter` stateless with structured query-stripped logging

**What**: Remove `private msg: string` from `src/common/filters/type-orm-exceptions/type-orm-exceptions.filter.ts`, guard `driverError`, inject `StructuredLoggerService`, strip query strings, emit single-line JSON `warn` logs, and add unit tests in `src/common/filters/type-orm-exceptions/type-orm-exceptions.filter.spec.ts`.
**Where**: `src/common/filters/type-orm-exceptions/type-orm-exceptions.filter.ts`, `src/common/filters/type-orm-exceptions/type-orm-exceptions.filter.spec.ts`
**Depends on**: T14
**Reuses**: `StructuredLoggerService`, `stripQueryString`
**Requirement**: OBS-09

**Done when**:

- [x] No mutable `msg` field exists on `TypeOrmExceptionsFilter`
- [x] Missing `driverError` does not throw `TypeError`
- [x] Emits single-line JSON `warn` with `category: 'operational'`, `event: 'db.exception'`, `outcome: 'failure'`, and query-stripped `path`
- [x] Preserves `23505` → `ConflictException('Duplicate record')` and `22001` → `BadRequestException(driverError.message)`
- [x] Gate check passes: `yarn test --runInBand`
- [x] Test count: all new tests in `type-orm-exceptions.filter.spec.ts` pass

**Tests**: unit
**Gate**: quick

**Commit**: `fix(filters): make TypeOrmExceptionsFilter stateless and emit structured JSON`

---

#### T16: Configure `trustProxy`, lifecycle hooks, and injected filters in `src/main.ts`

**What**: Update `src/main.ts` to import `'dotenv/config'`, validate env before constructing `new FastifyAdapter({ trustProxy: env.TRUST_PROXY })`, register `registerRequestLoggingHooks(...)`, and pass `app.get(StructuredLoggerService)` to all three updated exception filters.
**Where**: `src/main.ts`
**Depends on**: T15
**Reuses**: `validateEnv`, `registerRequestLoggingHooks`, `RequestContextService`, `StructuredLoggerService`
**Requirement**: OBS-07, OBS-09

**Done when**:

- [x] `FastifyAdapter` receives `{ trustProxy: env.TRUST_PROXY }`
- [x] `registerRequestLoggingHooks` is registered using DI `StructuredLoggerService`, `RequestContextService`, `SERVICE_NAME`, and `NODE_ENV`
- [x] `TypeOrmExceptionsFilter`, `ZodExceptionsFilter`, and `JwtExceptionsFilter` receive `StructuredLoggerService`
- [x] Gate check passes: `yarn build && yarn typecheck && yarn lint:check`

**Tests**: none
**Gate**: build

**Commit**: `feat(bootstrap): configure trustProxy, request hooks, and structured filters in main.ts`

---

#### T17: Wire `trustProxy`, lifecycle hooks, and injected filters in `test/support/database.ts`

**What**: Update `createTestApp()` in `test/support/database.ts` to mirror `main.ts` (`trustProxy: process.env.TRUST_PROXY === 'true'`, `registerRequestLoggingHooks`, and `StructuredLoggerService`-injected filters) and run the full existing unit + e2e suite.
**Where**: `test/support/database.ts`
**Depends on**: T16
**Reuses**: `registerRequestLoggingHooks`, `RequestContextService`, `StructuredLoggerService`
**Requirement**: OBS-07, OBS-09

**Done when**:

- [x] `createTestApp()` mirrors `main.ts` with `trustProxy`, `registerRequestLoggingHooks`, and injected filters
- [x] Gate check passes: `yarn test --runInBand && yarn test:e2e --runInBand`
- [x] Test count: all existing M1–M4 unit and e2e tests pass without weakening any assertion

**Tests**: e2e
**Gate**: full

**Commit**: `test(support): mirror M5a trustProxy, hooks, and structured filters in createTestApp`

---

### Phase 4: Audit Events & End-to-End Verification

#### T18: Emit auth audit events in `AuthController`

**What**: Inject optional `StructuredLoggerService` into `src/auth/auth.controller.ts` and emit PII-free `category: 'audit'` entries for `auth.login` (success and enumeration-safe failure), `auth.forgot_password_requested` (enumeration-safe), and `auth.password_changed` (success); add unit tests in `src/auth/auth.controller.spec.ts`.
**Where**: `src/auth/auth.controller.ts`, `src/auth/auth.controller.spec.ts`
**Depends on**: T17
**Reuses**: `StructuredLoggerService.audit()`
**Requirement**: OBS-10

**Done when**:

- [x] Login success emits `category: 'audit'`, `event: 'auth.login'`, `outcome: 'success'`, `target_user_id`, `auth_method: 'password' | 'otp'`
- [x] All login failure branches emit identical `category: 'audit'`, `event: 'auth.login'`, `outcome: 'failure'`, `reason: 'invalid_credentials'` (`AD-004`)
- [x] `forgotPassword` emits identical `category: 'audit'`, `event: 'auth.forgot_password_requested'`, `outcome: 'success'` across absent/inactive/active accounts (`AD-004`)
- [x] `changePassword` success emits `category: 'audit'`, `event: 'auth.password_changed'`, `outcome: 'success'`, `target_user_id`, `auth_method: 'password' | 'otp'`
- [x] Zero passwords, OTPs, emails, usernames, names, or tokens appear in any audit log line
- [x] Gate check passes: `yarn test --runInBand`
- [x] Test count: all new tests in `auth.controller.spec.ts` pass

**Tests**: unit
**Gate**: quick

**Commit**: `feat(auth): emit PII-free audit events for login, forgotPassword, and changePassword`

---

#### T19: Emit user lifecycle audit events in `UserService`

**What**: Inject optional `StructuredLoggerService` into `src/user/user.service.ts` and emit PII-free `category: 'audit'` entries for `user.created`, `user.role_changed` (with optional `previous_role`), and `user.deleted` only when database mutations affect rows; add unit tests in `src/user/user.service.spec.ts`.
**Where**: `src/user/user.service.ts`, `src/user/user.service.spec.ts`
**Depends on**: T18
**Reuses**: `StructuredLoggerService.audit()`
**Requirement**: OBS-10

**Done when**:

- [ ] `create()` emits `user.created` with `target_user_id` and `assigned_role` (no `name`, `email`, `username`, `password`)
- [ ] `patch(id, 'role', value, previousRole?)` emits `user.role_changed` with `target_user_id`, `new_role`, and optional `previous_role` only when `affected > 0`
- [ ] `patch()` for `name`/`email`/`password` does not emit `user.role_changed`
- [ ] `remove(id)` emits `user.deleted` with `target_user_id` only when `affected > 0`
- [ ] Gate check passes: `yarn test --runInBand`
- [ ] Test count: all existing `user.service.spec.ts` tests plus new audit tests pass

**Tests**: unit
**Gate**: quick

**Commit**: `feat(user): emit PII-free audit events for user create, role change, and soft delete`

---

#### T20: Pass `previousRole` in `UserController` and add M5a e2e suite `test/log-integrity.e2e-spec.ts`

**What**: Pass `response.data.role` as `previousRole` in `UserController.update` when `property === 'role'`, and add `test/log-integrity.e2e-spec.ts` proving end-to-end NDJSON integrity, request context, `trustProxy`, guard rejections (`401`/`403`/`429`), concurrent `AuthGuard` isolation, filter structured logs, and all seven audit events.
**Where**: `src/user/user.controller.ts`, `test/log-integrity.e2e-spec.ts`
**Depends on**: T19
**Reuses**: `createTestApp`, `resetDatabase`, `truncate` in `test/support/database.ts`
**Requirement**: OBS-03, OBS-06, OBS-07, OBS-08, OBS-09, OBS-10

**Done when**:

- [ ] `UserController.update` passes `response.data.role` to `userService.patch` when `patchUserDto.property === 'role'`
- [ ] `test/log-integrity.e2e-spec.ts` proves: valid single-line NDJSON on `stdout`/`stderr` (zero plain-text SQL); `x-request-id`/`x-correlation-id`/`origin`/`ip` (`trustProxy: false` vs `true`); single access log for `200`/`401`/`403`/`429` with `duration_ms >= 0`; concurrent `AuthGuard` actor isolation without PII; query-stripped structured JSON from `Jwt`/`Zod`/`TypeOrm` filters; and all 7 `category: 'audit'` events (including `previous_role` on role change) with zero secrets/PII
- [ ] Gate check passes: `yarn test --runInBand && yarn test:e2e --runInBand`
- [ ] Test count: all unit and e2e tests pass including new `log-integrity.e2e-spec.ts`

**Tests**: e2e
**Gate**: full

**Commit**: `test(observability): pass previousRole and add M5a log-integrity e2e suite`

---

## Checks

**C1** - `validateEnv` accepts valid `SERVICE_NAME` and `NODE_ENV` and rejects missing/empty/invalid values without exposing secrets (OBS-01, AC 1)
Proof: run unit | ✓ validateEnv › parses SERVICE_NAME and NODE_ENV and rejects invalid values without exposing secrets

**C2** - `validateEnv` parses `TRUST_PROXY` (`'true'`/`'false'` → boolean) and `DB_LOGGING` (`false`/`none`/valid CSV) and rejects invalid values (OBS-02, AC 3)
Proof: run unit | ✓ validateEnv › parses TRUST_PROXY and DB_LOGGING and rejects invalid values

**C3** - `.github/workflows/ci.yml` defines `SERVICE_NAME`, `NODE_ENV`, `TRUST_PROXY`, and `DB_LOGGING` (OBS-02, AC 7)
Proof: run unit | ✓ .github/workflows/ci.yml › sets required non-secret CI env vars and generates ephemeral RS256 keys

**C4** - `TypeOrmNdjsonLogger` emits single-line NDJSON for enabled `DB_LOGGING` levels and omits raw bind parameters (OBS-03, AC 1)
Proof: run unit | ✓ TypeOrmNdjsonLogger › routes enabled TypeORM events as single-line NDJSON without raw parameters

**C5** - `TypeOrmNdjsonLogger` suppresses disabled levels and logs slow queries at `warn` with `duration_ms` (OBS-03, AC 2)
Proof: run unit | ✓ TypeOrmNdjsonLogger › suppresses disabled levels and logs slow queries with duration_ms

**C6** - `StructuredLoggerService` includes `service`, `environment`, `category`, optional `event`/`outcome`, and active ALS context fields (OBS-04, AC 1)
Proof: run unit | ✓ StructuredLoggerService › attaches service, environment, category, event, outcome, and active request context

**C7** - `StructuredLoggerService.fatal` emits distinct `level: 'fatal'` to `stderr` even when `LOG_LEVEL` is `'error'` (OBS-04, AC 3)
Proof: run unit | ✓ StructuredLoggerService › emits distinct fatal level to stderr regardless of LOG_LEVEL

**C8** - `StructuredLoggerService` serializes `BigInt` values safely as decimal strings (OBS-05, AC 4)
Proof: run unit | ✓ StructuredLoggerService › serializes bigint values as decimal strings

**C9** - `StructuredLoggerService` recursively redacts all 18 `SENSITIVE_KEYS` case-insensitively (OBS-05, AC 5)
Proof: run unit | ✓ StructuredLoggerService › recursively redacts all 18 sensitive keys case-insensitively

**C10** - `RequestContextService` isolates concurrent async contexts and handles `setActor` safely (OBS-06, AC 1)
Proof: run unit | ✓ RequestContextService › isolates concurrent contexts and mutates active actor safely

**C11** - Fastify `onRequest`/`onResponse` hooks echo `x-request-id` and `x-correlation-id`, bind ALS, and emit one monotonic access log per status including `401`/`403`/`429` (OBS-07, AC 2)
Proof: run unit | ✓ request-logging.hooks › binds ALS context and emits one monotonic access log across status codes

**C12** - `AuthGuard` isolates concurrent `canActivate` calls and binds PII-minimal actor only on active user (OBS-08, AC 1)
Proof: run unit | ✓ AuthGuard › isolates concurrent requests and sets PII-minimal actor only on active users

**C13** - `JwtExceptionsFilter` is stateless and emits single-line query-stripped JSON `warn` logs (OBS-09, AC 4)
Proof: run unit | ✓ JwtExceptionsFilter › emits query-stripped structured JSON without mutable state

**C14** - `ZodExceptionsFilter` is stateless, handles empty `errors`, and emits single-line query-stripped JSON `warn` logs (OBS-09, AC 4)
Proof: run unit | ✓ ZodExceptionsFilter › emits query-stripped structured JSON and handles empty errors safely

**C15** - `TypeOrmExceptionsFilter` is stateless, guards `driverError`, and emits single-line query-stripped JSON `warn` logs (OBS-09, AC 4)
Proof: run unit | ✓ TypeOrmExceptionsFilter › emits query-stripped structured JSON and preserves mapped DB exceptions

**C16** - `AuthController` emits PII-free enumeration-safe audit events for login success/failure, `forgotPassword`, and `changePassword` (OBS-10, AC 1)
Proof: run unit | ✓ AuthController audit › emits PII-free audit events for login, forgotPassword, and changePassword

**C17** - `UserService` emits PII-free audit events for `user.created`, `user.role_changed`, and `user.deleted` only when rows are affected (OBS-10, AC 5)
Proof: run unit | ✓ UserService audit › emits PII-free audit events on create, affected role change, and affected delete

**C18** - E2E suite proves NDJSON integrity, `trustProxy: false` vs `true`, single access logs for `401`/`403`/`429`, concurrent `AuthGuard`, filter JSON, and all 7 audit events (OBS-03, OBS-07, OBS-10, AC 1)
Proof: run e2e | ✓ log-integrity (e2e) › emits valid single-line NDJSON with context, single guard rejection logs, and all seven audit events

---

## Handoff

**Settled mid-build:** none
**Dispatched:** Batch Worker 1 (Phase 1: T1–T5) at HEAD `f2b22e3` - returned; Batch Worker 2 (Phase 2: T6–T10) at HEAD `8b34305` - returned; Batch Worker 3 (Phase 3: T11–T17) at HEAD `004e0f4` - returned; Batch Worker 4 (Phase 4: T18–T20) at HEAD `530a116` - in progress
**Walked:** none

---

## Phase Execution Map

```
Phase 1 → Phase 2 → Phase 3 → Phase 4

Phase 1:  T1 → T2 → T3 → T4 → T5
Phase 2:  T6 → T7 → T8 → T9 → T10
Phase 3:  T11 → T12 → T13 → T14 → T15 → T16 → T17
Phase 4:  T18 → T19 → T20
```

Execution is strictly sequential within each phase. Batches pack cleanly onto whole phase boundaries:
- Batch 1: Phase 1 (5 tasks)
- Batch 2: Phase 2 (5 tasks)
- Batch 3: Phase 3 (7 tasks)
- Batch 4: Phase 4 (3 tasks)

---

## Task Granularity Check

| Task | Scope | Status |
| --- | --- | --- |
| T1: Validate env vars in `env.ts` | 1 module + spec | ✅ Granular |
| T2: Document env vars in `.env.example` | 1 file | ✅ Granular |
| T3: Env defaults in `test/support/database.ts` | 1 file | ✅ Granular |
| T4: CI workflow env vars + spec | 1 file + spec | ✅ Granular |
| T5: `RequestContextService` | 1 service + spec | ✅ Granular |
| T6: Harden `StructuredLoggerService` | 1 service + spec | ✅ Granular |
| T7: Wire `LoggerModule` | 1 module | ✅ Granular |
| T8: `TypeOrmNdjsonLogger` | 1 adapter + spec | ✅ Granular |
| T9: `AppDataSource` logger swap | 1 file | ✅ Granular |
| T10: `AppModule` async TypeORM + drop `APP_INTERCEPTOR` | 1 module | ✅ Granular |
| T11: Fastify `request-logging.hooks.ts` | 1 module + spec | ✅ Granular |
| T12: `AuthGuard` race fix + actor binding | 1 guard + spec | ✅ Granular |
| T13: `JwtExceptionsFilter` | 1 filter + spec | ✅ Granular |
| T14: `ZodExceptionsFilter` | 1 filter + spec | ✅ Granular |
| T15: `TypeOrmExceptionsFilter` | 1 filter + spec | ✅ Granular |
| T16: `main.ts` bootstrap wiring | 1 file | ✅ Granular |
| T17: `test/support/database.ts` `createTestApp()` wiring | 1 file | ✅ Granular |
| T18: `AuthController` audit events | 1 controller + spec | ✅ Granular |
| T19: `UserService` audit events | 1 service + spec | ✅ Granular |
| T20: `UserController` `previousRole` + `log-integrity.e2e-spec.ts` | 1 file + e2e suite | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Task | Depends On (task body) | Diagram Shows | Status |
| --- | --- | --- | --- |
| T1 | None | Start of Phase 1 | ✅ Match |
| T2 | T1 | T1 → T2 | ✅ Match |
| T3 | T2 | T2 → T3 | ✅ Match |
| T4 | T3 | T3 → T4 | ✅ Match |
| T5 | T4 | T4 → T5 | ✅ Match |
| T6 | T5 | Phase 1 → Phase 2 (T6) | ✅ Match |
| T7 | T6 | T6 → T7 | ✅ Match |
| T8 | T7 | T7 → T8 | ✅ Match |
| T9 | T8 | T8 → T9 | ✅ Match |
| T10 | T9 | T9 → T10 | ✅ Match |
| T11 | T10 | Phase 2 → Phase 3 (T11) | ✅ Match |
| T12 | T11 | T11 → T12 | ✅ Match |
| T13 | T12 | T12 → T13 | ✅ Match |
| T14 | T13 | T13 → T14 | ✅ Match |
| T15 | T14 | T14 → T15 | ✅ Match |
| T16 | T15 | T15 → T16 | ✅ Match |
| T17 | T16 | T16 → T17 | ✅ Match |
| T18 | T17 | Phase 3 → Phase 4 (T18) | ✅ Match |
| T19 | T18 | T18 → T19 | ✅ Match |
| T20 | T19 | T19 → T20 | ✅ Match |

---

## Test Co-location Validation

| Task | Code Layer Created/Modified | Matrix Requires | Task Says | Status |
| --- | --- | --- | --- | --- |
| T1 | Config / validator (`env.ts`) | unit | unit | ✅ OK |
| T2 | `.env.example` | none | none | ✅ OK |
| T3 | Test helper (`test/support/database.ts` env defaults) | none | none | ✅ OK |
| T4 | CI workflow (`.github/workflows/ci.yml`) | unit | unit | ✅ OK |
| T5 | Request context (`RequestContextService`) | unit | unit | ✅ OK |
| T6 | Structured logger (`StructuredLoggerService`) | unit | unit | ✅ OK |
| T7 | Module wiring (`logger.module.ts`) | none | none | ✅ OK |
| T8 | TypeORM NDJSON logger (`TypeOrmNdjsonLogger`) | unit | unit | ✅ OK |
| T9 | Static data-source (`data-source.ts`) | none | none | ✅ OK |
| T10 | Module wiring (`app.module.ts`) | none | none | ✅ OK |
| T11 | Request logging hooks (`request-logging.hooks.ts`) | unit | unit | ✅ OK |
| T12 | Auth guard (`AuthGuard`) | unit | unit | ✅ OK |
| T13 | Exception filter (`JwtExceptionsFilter`) | unit | unit | ✅ OK |
| T14 | Exception filter (`ZodExceptionsFilter`) | unit | unit | ✅ OK |
| T15 | Exception filter (`TypeOrmExceptionsFilter`) | unit | unit | ✅ OK |
| T16 | Bootstrap (`main.ts`) | none | none | ✅ OK |
| T17 | Full HTTP observability pipeline (`createTestApp()`) | e2e | e2e | ✅ OK |
| T18 | Audit emitter (`AuthController`) | unit | unit | ✅ OK |
| T19 | Audit emitter (`UserService`) | unit | unit | ✅ OK |
| T20 | `UserController` + M5a e2e suite | e2e | e2e | ✅ OK |
