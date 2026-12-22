# M4 — Operations Design

**Spec**: `.specs/features/m4-operations/spec.md`
**Status**: Approved

---

## Architecture Overview

M4 adds three cohesive operational capabilities with zero new npm dependencies, conforming strictly to `AD-007` (real PostgreSQL e2e tests + pure-logic unit tests) and `AD-009` (all configurable values validated from `.env` via `src/config/env.ts` and documented in `.env.example`):

1. **Structured Logging & Correlation (`LoggerModule`, `StructuredLoggerService`, `LoggingInterceptor`)** — global module exporting a NestJS-compatible `LoggerService` that writes single-line JSON to `stdout`/`stderr`, filters by `LOG_LEVEL`, and recursively redacts sensitive keys. `LoggingInterceptor` is registered via `APP_INTERCEPTOR` so both `main.ts` and `createTestApp()` automatically assign/echo `x-request-id` and log completion/error JSON entries with query-stripped `path`.
2. **Health Probes (`HealthModule`, `HealthController`, `HealthService`, `@SkipRateLimit()`)** — exposes `GET /health` (liveness, no DB access) and `GET /health/ready` (readiness, `SELECT 1` bounded by `HEALTH_CHECK_TIMEOUT_MS`). Both handlers carry `@SkipRateLimit()`, which `RateLimitGuard` checks before consuming counters.
3. **CI Pipeline (`.github/workflows/ci.yml` + `src/config/ci-workflow.spec.ts`)** — GitHub Actions workflow using Node.js 22, Yarn frozen lockfile, `postgres:16-alpine` with `pg_isready`, ephemeral `openssl`-generated RS256 test keys, and the repo's exact validation scripts.

```mermaid
sequenceDiagram
    participant Client
    participant RateLimitGuard
    participant LoggingInterceptor
    participant HealthController
    participant HealthService
    participant PostgreSQL
    participant StructuredLoggerService

    Client->>LoggingInterceptor: HTTP Request (optional x-request-id)
    LoggingInterceptor->>LoggingInterceptor: Validate x-request-id or crypto.randomUUID()
    LoggingInterceptor-->>Client: Set response header x-request-id
    LoggingInterceptor->>RateLimitGuard: Execute guards
    alt Route has @SkipRateLimit()
        RateLimitGuard-->>HealthController: Allow (bypass counter)
    else Normal route
        RateLimitGuard-->>HealthController: Check per-IP limit
    end
    opt GET /health
        HealthController-->>LoggingInterceptor: 200 { status: "ok", uptimeSeconds, timestamp }
    end
    opt GET /health/ready
        HealthController->>HealthService: checkReadiness()
        HealthService->>PostgreSQL: SELECT 1 (timeout: HEALTH_CHECK_TIMEOUT_MS)
        alt Responds in time
            PostgreSQL-->>HealthService: OK
            HealthService-->>HealthController: { status: "ok", checks: { database: "up" } }
            HealthController-->>LoggingInterceptor: 200 OK
        else Rejects or times out
            PostgreSQL-->>HealthService: Error / Timeout
            HealthService->>StructuredLoggerService: error("Database readiness check failed", sanitizedMeta)
            HealthService-->>HealthController: Throw ServiceUnavailableException
            HealthController-->>LoggingInterceptor: 503 { status: "error", checks: { database: "down" } }
        end
    end
    LoggingInterceptor->>StructuredLoggerService: info/error JSON { requestId, method, path, statusCode, durationMs }
    StructuredLoggerService-->>Client: stdout/stderr single-line JSON (redacted)
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
| --- | --- | --- |
| `validateEnv` & `positiveInt()` | `src/config/env.ts` | Extend `envSchema` with `LOG_LEVEL` enum and `HEALTH_CHECK_TIMEOUT_MS: positiveInt()` |
| `RateLimit` / `RATE_LIMIT_SCOPE_KEY` | `src/common/rate-limit/rate-limit.decorator.ts` | Add `SKIP_RATE_LIMIT_KEY` and `SkipRateLimit()` using the same `SetMetadata` pattern |
| `RateLimitGuard` | `src/common/rate-limit/rate-limit.guard.ts` | Check `reflector.getAllAndOverride<boolean>(SKIP_RATE_LIMIT_KEY, ...)` before counter consumption |
| `LoggingInterceptor` | `src/common/interceptors/logging/logging.interceptor.ts` | Replace legacy `Logger.log` text strings with `x-request-id` correlation and structured JSON access logs |
| `AppModule` | `src/app.module.ts` | Import `LoggerModule` and `HealthModule`, register `APP_INTERCEPTOR` for `LoggingInterceptor` |
| `main.ts` | `src/main.ts` | Pass `{ bufferLogs: true }` to `NestFactory.create` and bind `app.useLogger(app.get(StructuredLoggerService))` |
| `createTestApp()` | `test/support/database.ts` | Add default `LOG_LEVEL` and `HEALTH_CHECK_TIMEOUT_MS` fallbacks when unset (same pattern as `EMAIL_USER`/`EMAIL_PASS`) |

### Integration Points

| System | Integration Method |
| --- | --- |
| PostgreSQL (TypeORM `DataSource`) | Injected into `HealthService` to run `SELECT 1` inside a bounded `Promise.race` with timer cleanup |
| Fastify (`FastifyRequest` / `FastifyReply`) | `LoggingInterceptor` reads `request.headers['x-request-id']`, sets `response.header('x-request-id', requestId)`, strips query string from `request.url` |
| NestJS Logger lifecycle | `bufferLogs: true` buffers startup logs until `app.useLogger(app.get(StructuredLoggerService))` runs |
| GitHub Actions | `.github/workflows/ci.yml` executes repo scripts with `postgres:16-alpine` service container and ephemeral RS256 keys |

---

## Components

### Environment Validator Extension
- **Purpose**: Validate `LOG_LEVEL` and `HEALTH_CHECK_TIMEOUT_MS` fail-fast at boot without leaking secrets.
- **Location**: `src/config/env.ts` (and `src/config/env.spec.ts`)
- **Interfaces**:
  - `LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error'])` (trimmed via `z.string().trim()` preprocess so trailing whitespace is handled cleanly)
  - `HEALTH_CHECK_TIMEOUT_MS: positiveInt()`
  - `export type LogLevel = 'debug' | 'info' | 'warn' | 'error'`
- **Dependencies**: `zod` (already installed)
- **Reuses**: Existing `positiveInt()` helper and `validateEnv()` error formatting

### `StructuredLoggerService` & `LoggerModule`
- **Purpose**: Emit single-line structured JSON logs to `stdout`/`stderr` with level filtering, recursive secret redaction, and safe `Error`/circular serialization.
- **Location**: `src/common/logging/structured-logger.service.ts`, `src/common/logging/logger.module.ts`
- **Interfaces**:
  - Implements NestJS `LoggerService`: `log(message, ...optionalParams)`, `error(message, ...optionalParams)`, `warn(message, ...optionalParams)`, `debug(message, ...optionalParams)`, `verbose(message, ...optionalParams)`, `fatal(message, ...optionalParams)`
  - `emit(level: LogLevel, message: unknown, context?: string, meta?: Record<string, unknown>): void`
  - Exported pure helpers for direct unit testing: `redactSensitive(value: unknown, seen?: WeakSet<object>): unknown`, `normalizeContextAndMeta(optionalParams: unknown[]): { context?: string; meta?: Record<string, unknown> }`
  - `LoggerModule` decorated with `@Global()`, providing `StructuredLoggerService` via factory reading `ConfigService.getOrThrow<LogLevel>('LOG_LEVEL')`
- **Dependencies**: Node.js built-ins only (`process.stdout`, `process.stderr`), `@nestjs/common`, `@nestjs/config`
- **Reuses**: Existing `ConfigModule` (`isGlobal: true`)

**Redaction rules**:
- Sensitive key set (compared via `key.toLowerCase()`):
  `password`, `newpassword`, `authorization`, `cookie`, `set-cookie`, `accesstoken`, `refreshtoken`, `otp`, `token`
- Matching keys have their value replaced with `"[REDACTED]"`.
- Non-matching object values and array elements are traversed recursively.
- Circular references serialize to `"[Circular]"`.
- `Error` instances convert to `{ name, message, stack }` with any enumerable custom properties redacted.

**Stream routing & severity order**:
- `LEVEL_ORDER = { debug: 10, info: 20, warn: 30, error: 40 }`
- `debug`, `info` (and Nest `log`, `verbose`) → `process.stdout.write(line + '\n')`
- `warn`, `error` (and Nest `fatal`) → `process.stderr.write(line + '\n')`

### `LoggingInterceptor`
- **Purpose**: Propagate or generate safe `x-request-id` headers and emit single-line JSON HTTP access logs on completion and error.
- **Location**: `src/common/interceptors/logging/logging.interceptor.ts` (and `logging.interceptor.spec.ts`)
- **Interfaces**:
  - `resolveRequestId(headerValue: string | string[] | undefined): string` (exported pure helper: trims string, validates `/^[A-Za-z0-9_-]{1,128}$/`, else `crypto.randomUUID()`)
  - `stripQueryString(url: string | undefined): string` (returns substring before `?`, defaulting to `'/'`)
  - `intercept(context: ExecutionContext, next: CallHandler): Observable<unknown>`
- **Dependencies**: Node.js `crypto.randomUUID`, `rxjs` (`tap`, `catchError`, `throwError`), `StructuredLoggerService`
- **Reuses**: Existing interceptor location; replaces `app.useGlobalInterceptors(new LoggingInterceptor())` with `APP_INTERCEPTOR` DI provider in `AppModule`

### `@SkipRateLimit()` & `RateLimitGuard` Update
- **Purpose**: Exempt operational probes from per-IP rate limiting so orchestrators never receive `429`.
- **Location**: `src/common/rate-limit/rate-limit.decorator.ts`, `src/common/rate-limit/rate-limit.guard.ts` (and `rate-limit.guard.spec.ts`)
- **Interfaces**:
  - `export const SKIP_RATE_LIMIT_KEY = 'skipRateLimit';`
  - `export const SkipRateLimit = () => SetMetadata(SKIP_RATE_LIMIT_KEY, true);`
- **Dependencies**: `@nestjs/common`, `@nestjs/core` (`Reflector`)
- **Reuses**: Same `Reflector.getAllAndOverride` pattern already in `RateLimitGuard`

### `HealthService`, `HealthController`, `HealthModule`
- **Purpose**: Provide liveness (`GET /health`) and bounded PostgreSQL readiness (`GET /health/ready`) endpoints without leaking secrets.
- **Location**: `src/health/health.service.ts`, `src/health/health.controller.ts`, `src/health/health.module.ts`
- **Interfaces**:
  - `HealthService.getLiveness(): { status: 'ok'; uptimeSeconds: number; timestamp: string }`
  - `HealthService.checkReadiness(): Promise<{ status: 'ok'; checks: { database: 'up' } }>` (throws `ServiceUnavailableException({ status: 'error', checks: { database: 'down' } })` on query failure or timeout)
  - `HealthController`:
    - `@SkipRateLimit() @Get('health')` → returns `200` liveness payload
    - `@SkipRateLimit() @Get('health/ready')` → returns `200` readiness payload or `503` error payload
- **Dependencies**: TypeORM `DataSource`, `ConfigService` (`HEALTH_CHECK_TIMEOUT_MS`), `StructuredLoggerService`
- **Reuses**: Existing TypeORM `DataSource` provided globally by `TypeOrmModule.forRoot(...)`

**Timeout handling**:
```typescript
let timer: NodeJS.Timeout | undefined;
try {
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('Database readiness check timed out')),
      timeoutMs,
    );
  });
  await Promise.race([this.dataSource.query('SELECT 1'), timeoutPromise]);
  return { status: 'ok', checks: { database: 'up' } };
} catch (error) {
  this.logger.error('Database readiness check failed', 'HealthService', {
    reason: error instanceof Error && error.message === 'Database readiness check timed out'
      ? 'timeout'
      : 'database_error',
  });
  throw new ServiceUnavailableException({
    status: 'error',
    checks: { database: 'down' },
  });
} finally {
  if (timer) clearTimeout(timer);
}
```
Notice we deliberately log `reason: 'timeout' | 'database_error'` instead of raw `error.message`, guaranteeing neither the HTTP response nor the log leaks connection strings or passwords even from driver errors!

### CI Workflow & Structural Test
- **Purpose**: Automate build, typecheck, lint, unit, and PostgreSQL e2e checks in GitHub Actions and prevent config drift.
- **Location**: `.github/workflows/ci.yml`, `src/config/ci-workflow.spec.ts`
- **Key structure**:
  - `on`: `push` (`main`, `development`) and `pull_request` (`main`, `development`)
  - `jobs.test.runs-on`: `ubuntu-latest`
  - `services.postgres`: `image: postgres:16-alpine`, `ports: [5432:5432]`, `options: --health-cmd "pg_isready -U postgres -d esquadri_test" --health-interval 10s --health-timeout 5s --health-retries 5`
  - Node.js 22 via `actions/setup-node@v4` with `cache: 'yarn'`
  - Step generating ephemeral RS256 access & refresh keypairs via `openssl genpkey` / `openssl pkey -pubout` and appending base64/single-line PEM (or multiline heredoc `EOF` syntax) to `$GITHUB_ENV`
  - Explicit non-secret CI env vars for every required `validateEnv` key including `LOG_LEVEL: info` and `HEALTH_CHECK_TIMEOUT_MS: 2000`
  - Commands: `yarn install --frozen-lockfile`, `yarn build`, `yarn typecheck`, `yarn lint:check`, `yarn test --runInBand`, `yarn test:e2e --runInBand`

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
| --- | --- | --- |
| Missing/invalid `LOG_LEVEL` or `HEALTH_CHECK_TIMEOUT_MS` at boot | `validateEnv` throws listing offending key names only | Process fails fast with clear non-secret error message |
| DB query error or timeout on `GET /health/ready` | `HealthService` clears timer, logs `{ reason: 'timeout' \| 'database_error' }`, throws `ServiceUnavailableException` | HTTP `503` `{ "status": "error", "checks": { "database": "down" } }` |
| Malformed/oversized `x-request-id` header | `resolveRequestId` discards header and generates `crypto.randomUUID()` | Request succeeds normally with safe UUID in `x-request-id` response header |
| Circular ref or `Error` object in log metadata | `redactSensitive` uses `WeakSet` and normalizes `Error` instances | Entry still serializes as single-line JSON without crashing request |
| Request handler throws `HttpException` or unknown error | `LoggingInterceptor` logs `error` JSON with derived `statusCode` (`500` fallback) and rethrows | Client receives normal exception filter/Nest error response |

---

## Risks & Concerns

| Concern | Location (file:line) | Impact | Mitigation |
| --- | --- | --- | --- |
| `TypeOrmExceptionsFilter` logs raw `exception.message` via `Logger.warn` | `src/common/filters/type-orm-exceptions/type-orm-exceptions.filter.ts:30` | Non-health DB errors may emit raw driver text into structured logs | `HealthService` catches all DB errors internally before filters run; existing filter is outside M4 scope (tracked as tech debt) |
| `createTestApp()` previously did not register `LoggingInterceptor` | `test/support/database.ts:62` | Interceptor behavior would not run in e2e tests if only registered in `main.ts` | Register `LoggingInterceptor` via `APP_INTERCEPTOR` in `AppModule` so both `main.ts` and `createTestApp()` exercise the exact same pipeline |
| Developer `.env` lacks new required M4 keys (`LOG_LEVEL`, `HEALTH_CHECK_TIMEOUT_MS`) | `.env` (untracked) | Boot or e2e fails if developer/test runner has not updated `.env` | Document both in `.env.example`, set test fallbacks in `test/support/database.ts` when unset, and set explicit values in `.github/workflows/ci.yml` |
| Dangling `setTimeout` handle during Jest teardown on readiness check | `src/health/health.service.ts` | Open-handle warnings or hung Jest process | Always clear timeout timer in `finally` block |
| Multiline PEM keys in GitHub Actions `$GITHUB_ENV` | `.github/workflows/ci.yml` | Single-line `KEY=VAL` breaks on newlines in `$GITHUB_ENV` | Use GitHub Actions delimiter syntax (`KEY<<EOF` ... `EOF`) when writing `openssl`-generated PEM keys |

---

## Tech Decisions (only non-obvious ones)

| Decision | Choice | Rationale |
| --- | --- | --- |
| Zero new npm dependencies | Use Node built-ins (`crypto.randomUUID`, `process.stdout`/`stderr`) and NestJS `LoggerService` | Keeps `nest-base-api` template lean and avoids adding `pino`/`winston`/`@nestjs/terminus` |
| `APP_INTERCEPTOR` for `LoggingInterceptor` | Provide in `AppModule` instead of `main.ts` `app.useGlobalInterceptors` | Enables DI of `StructuredLoggerService` and guarantees parity between production boot and `createTestApp()` |
| `@SkipRateLimit()` metadata decorator | Extend `src/common/rate-limit/rate-limit.decorator.ts` and check in `RateLimitGuard` | Reuses existing NestJS `Reflector` pattern and protects health probes from `429` |
| `reason` enum in readiness failure logs | Log `'timeout'` or `'database_error'` instead of raw DB error message | Prevents leaking PostgreSQL credentials/URLs into structured log streams |
| Pure unit test for CI workflow | `src/config/ci-workflow.spec.ts` asserts YAML structure & required keys without `js-yaml` | Detects broken triggers, missing env keys, or dropped commands without adding dependencies |
