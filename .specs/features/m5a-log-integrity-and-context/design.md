# M5a — Log Integrity & Request Context Design

**Spec**: `.specs/features/m5a-log-integrity-and-context/spec.md`
**Status**: Approved

---

## Architecture Overview

M5a establishes a single NDJSON pipeline backed by Node's built-in `AsyncLocalStorage` and Fastify lifecycle hooks—with zero new npm dependencies. `onRequest` initializes the request context (`request_id`, `correlation_id`, `service`, `environment`, `origin`, `ip`, `actor: { type: 'anonymous' }`) and records a monotonic `process.hrtime.bigint()` start timestamp in a `WeakMap<FastifyRequest, bigint>`. Every downstream layer (`AuthGuard`, exception filters, `TypeOrmNdjsonLogger`, `AuthController`, `UserService`) automatically inherits that context through `StructuredLoggerService`, and `onResponse` emits exactly one structured HTTP access log line for every request—including `401`, `403`, and `429` rejected by guards.

```mermaid
sequenceDiagram
    participant Client
    participant Fastify as Fastify (onRequest / onResponse)
    participant ALS as RequestContextService (AsyncLocalStorage)
    participant Guard as AuthGuard / RateLimitGuard
    participant App as Controller / Service / TypeORM
    participant Filter as Exception Filters
    participant Log as StructuredLoggerService

    Client->>Fastify: HTTP Request (x-request-id, x-correlation-id, origin)
    Fastify->>Fastify: Record hrtime.bigint() in WeakMap & set response headers
    Fastify->>ALS: runWithContext({ request_id, correlation_id, service, environment, origin, ip, actor: anonymous }, done)
    ALS->>Guard: Execute guards (local request variable)
    alt Guard rejects (401 / 403 / 429)
        Guard-->>Filter: Throw exception (actor stays anonymous)
        Filter->>Log: warn JSON (query-stripped path, inherits ALS)
    else Guard succeeds
        Guard->>ALS: setActor({ type: 'user', id, role, auth_method: 'jwt_cookie' })
        ALS->>App: Execute controller/service/DB
        App->>Log: TypeOrmNdjsonLogger / audit() (inherits ALS)
        App-->>Fastify: HTTP Response
    end
    Fastify->>Log: onResponse emits single access log (monotonic duration_ms, canonical + M4 aliases)
    Fastify-->>Client: HTTP Response (with x-request-id & x-correlation-id)
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
| --- | --- | --- |
| `validateEnv`, `positiveInt`, `LOG_LEVELS` | `src/config/env.ts` | Extend with `NODE_ENVS`, `TYPEORM_LOG_LEVELS`, `parseDbLogging`, `SERVICE_NAME`, `NODE_ENV`, `TRUST_PROXY`, `DB_LOGGING` |
| `StructuredLoggerService`, `redactSensitive`, `normalizeContextAndMeta` | `src/common/logging/structured-logger.service.ts` | Extend in place with `category`, `event`, `outcome`, `service`, `environment`, `fatal`, `BigInt` replacer, 18 `SENSITIVE_KEYS`, ALS enrichment, and `audit()` helper |
| `LoggerModule` | `src/common/logging/logger.module.ts` | Provide & export `RequestContextService` and inject it + `SERVICE_NAME`/`NODE_ENV` into `StructuredLoggerService` |
| `resolveRequestId`, `stripQueryString` | `src/common/interceptors/logging/logging.interceptor.ts` | Reuse directly in `request-logging.hooks.ts` and the 3 exception filters |
| `AppDataSource` | `src/database/data-source.ts` | Replace `logging: true` with `TypeOrmNdjsonLogger`; reuse options inside `TypeOrmModule.forRootAsync` |
| `createTestApp`, `useTestDatabase` | `test/support/database.ts` | Add the 4 env defaults, `trustProxy`, `registerRequestLoggingHooks`, and `StructuredLoggerService`-injected filters |

### Integration Points

| System | Integration Method |
| --- | --- |
| Fastify v4 (`@nestjs/platform-fastify`) | `FastifyAdapter({ trustProxy })` + `fastify.addHook('onRequest', ...)` + `fastify.addHook('onResponse', ...)` |
| NestJS DI | `@Global() LoggerModule` exports `RequestContextService` and `StructuredLoggerService` for guards, controllers, services, filters, and `TypeOrmModule.forRootAsync` |
| TypeORM 0.3 | Custom `TypeOrmNdjsonLogger implements Logger` configured on both `AppDataSource` and `TypeOrmModule.forRootAsync` |
| GitHub Actions CI | Add `SERVICE_NAME`, `NODE_ENV`, `TRUST_PROXY`, `DB_LOGGING` to `.github/workflows/ci.yml` `env:` |

---

## Components

### 1. Environment Configuration (`env.ts`)

- **Purpose**: Validate and parse `SERVICE_NAME`, `NODE_ENV`, `TRUST_PROXY`, and `DB_LOGGING` fail-fast at boot (`AD-009`).
- **Location**: `src/config/env.ts`
- **Interfaces**:
  - `NODE_ENVS = ['development', 'test', 'production'] as const`, `type NodeEnv`
  - `TYPEORM_LOG_LEVELS = ['query', 'error', 'schema', 'warn', 'info', 'log', 'migration'] as const`, `type TypeOrmLogLevel`
  - `parseDbLogging(raw: string): TypeOrmLogLevel[] | false` — throws on empty string, unknown tokens, or mixing `false`/`none` with levels; deduplicates valid level list preserving order
  - `envSchema` extended with `SERVICE_NAME: string`, `NODE_ENV: NodeEnv`, `TRUST_PROXY: boolean`, `DB_LOGGING: TypeOrmLogLevel[] | false`
- **Dependencies**: `zod` (already installed)
- **Reuses**: `nonEmptyString()`, `validateEnv()`

### 2. `RequestContextService`

- **Purpose**: Maintain per-execution request/actor context via Node's `AsyncLocalStorage` across HTTP requests and internal/CLI runs.
- **Location**: `src/common/logging/request-context.service.ts`
- **Interfaces**:
  - `runWithContext<T>(context: RequestContext, fn: () => T): T`
  - `getContext(): RequestContext | undefined`
  - `setActor(actor: Actor): void` — mutates `store.actor` in place when a context is active; no-op otherwise
- **Dependencies**: `node:async_hooks` (`AsyncLocalStorage`), `@nestjs/common` (`@Injectable`)
- **Reuses**: None (new small injectable service)

### 3. `StructuredLoggerService` (hardened)

- **Purpose**: Emit single-line NDJSON enriched with service metadata, category, outcome, and active `RequestContextService` fields while preventing `BigInt` crashes and PII/secret leakage.
- **Location**: `src/common/logging/structured-logger.service.ts`
- **Interfaces**:
  - `type LogCategory = 'operational' | 'audit' | 'business'`
  - `type LogOutcome = 'success' | 'failure'`
  - `type EffectiveLogLevel = LogLevel | 'fatal'`
  - `constructor(level?: LogLevel, contextService?: RequestContextService, defaults?: { service?: string; environment?: string })`
  - `emit(level: EffectiveLogLevel, message: unknown, context?: string, meta?: Record<string, unknown>): void`
  - `fatal(message: unknown, ...optionalParams: unknown[]): void` — emits `level: 'fatal'` to `stderr`
  - `audit(event: string, outcome: LogOutcome, context: string, meta?: Record<string, unknown>): void` — emits `info` (success) or `warn` (failure) with `{ ...meta, category: 'audit', event, outcome }`
- **Dependencies**: `RequestContextService` (optional for direct unit instantiation), `LogLevel` from `src/config/env.ts`
- **Reuses**: Existing `redactSensitive`, `normalizeContextAndMeta`
- **Key details**:
  - `LEVEL_ORDER = { debug: 10, info: 20, warn: 30, error: 40, fatal: 50 }`.
  - `RESERVED_KEYS = new Set(['timestamp', 'level', 'context', 'message', 'service', 'environment'])` so `category`, `event`, `outcome` remain writable from `meta`.
  - `JSON.stringify(entry, (_key, val) => (typeof val === 'bigint' ? val.toString() : val))`.
  - `SENSITIVE_KEYS` (18 keys, lowercased): `password`, `newpassword`, `authorization`, `cookie`, `set-cookie`, `accesstoken`, `refreshtoken`, `access_token`, `refresh_token`, `otp`, `token`, `secret`, `apikey`, `x-api-key`, `sessionid`, `email`, `cpf`, `cnpj`.
  - When `contextService?.getContext()` is defined, attaches `request_id`, `correlation_id`, `origin`, `ip`, `actor`, and overrides `service`/`environment` from the store.

### 4. `TypeOrmNdjsonLogger`

- **Purpose**: Adapt TypeORM's `Logger` interface to `StructuredLoggerService` so database events never emit plain text or raw bind parameter values.
- **Location**: `src/database/typeorm-ndjson.logger.ts`
- **Interfaces**:
  - `constructor(logger: StructuredLoggerService, dbLogging: TypeOrmLogLevel[] | false)`
  - `logQuery(query: string, parameters?: unknown[]): void` (`debug`, gated by `'query'`, `event: 'db.query'`)
  - `logQueryError(error: string | Error, query: string, parameters?: unknown[]): void` (`error`, gated by `'error'`, `event: 'db.query_error'`)
  - `logQuerySlow(time: number, query: string, parameters?: unknown[]): void` (`warn`, always emitted when TypeORM flags slow query, `event: 'db.query_slow'`, `duration_ms: time`)
  - `logSchemaBuild(message: string): void` (`info`, gated by `'schema'`, `event: 'db.schema_build'`)
  - `logMigration(message: string): void` (`info`, gated by `'migration'`, `event: 'db.migration'`)
  - `log(level: 'log' | 'info' | 'warn', message: unknown): void` (`'log'`→`debug`, `'info'`→`info`, `'warn'`→`warn`, gated by matching token)
- **Dependencies**: `typeorm` (`Logger`), `StructuredLoggerService`, `TypeOrmLogLevel`
- **Reuses**: `StructuredLoggerService.emit()`
- **Key details**: `query` events never include raw `parameters`—only `parameter_count: parameters?.length ?? 0`.

### 5. Fastify Request Logging Hooks (`request-logging.hooks.ts`)

- **Purpose**: Bind `RequestContextService` in `onRequest` and emit one monotonic access log line in `onResponse` (covering `401`/`403`/`429` rejected by guards).
- **Location**: `src/common/logging/request-logging.hooks.ts`
- **Interfaces**:
  - `resolveCorrelationId(headerValue: string | string[] | undefined, fallbackRequestId: string): string`
  - `resolveOrigin(headerValue: string | string[] | undefined): string | null`
  - `registerRequestLoggingHooks(app: NestFastifyApplication, logger: StructuredLoggerService, requestContext: RequestContextService, defaults: { service: string; environment: string }): void`
- **Dependencies**: `fastify`, `@nestjs/platform-fastify`, `StructuredLoggerService`, `RequestContextService`
- **Reuses**: `resolveRequestId`, `stripQueryString` from `src/common/interceptors/logging/logging.interceptor.ts`
- **Key details**:
  - Uses a `WeakMap<FastifyRequest, bigint>` to track `process.hrtime.bigint()` start timestamps without mutating Fastify request properties.
  - Calls `requestContext.runWithContext(ctx, done)` inside `onRequest` so the store persists through guards, interceptors, route handlers, exception filters, and `onResponse`.
  - `onResponse` computes `durationMs = Number(process.hrtime.bigint() - startNs) / 1_000_000` (clamped `>= 0`).
  - Access log level: `statusCode >= 500` → `'error'`, `statusCode >= 400` → `'warn'`, else `'info'`.
  - Emits canonical snake_case fields (`request_id`, `correlation_id`, `method`, `path`, `status_code`, `duration_ms`, `origin`, `ip`, `actor`, `outcome`) plus backward-compatible M4 aliases (`requestId`, `statusCode`, `durationMs`).

### 6. `AuthGuard` (concurrency fix + actor binding)

- **Purpose**: Eliminate mutable `this.request` singleton race and bind PII-minimal authenticated `actor` into `RequestContextService`.
- **Location**: `src/auth/auth.guard.ts`
- **Interfaces**: `constructor(jwtService, userService, @Optional() requestContext?: RequestContextService)`
- **Reuses**: Existing JWT verification and `UserService.findAccessById()`
- **Key details**: Uses local `const request = context.switchToHttp().getRequest<FastifyRequest>()`. Calls `this.requestContext?.setActor({ type: 'user', id: access.id, role: access.role, auth_method: 'jwt_cookie' })` only after `access && access.isActive`.

### 7. Stateless Structured Exception Filters

- **Purpose**: Remove mutable `this.msg` / `msg` fields, strip query strings from `request.url`, and emit single-line NDJSON via injected `StructuredLoggerService`.
- **Locations**:
  - `src/common/filters/jwt-exceptions/jwt-exceptions.filter.ts` (`event: 'auth.jwt_error'`)
  - `src/common/filters/zod-exceptions/zod-exceptions.filter.ts` (`event: 'http.validation_error'`)
  - `src/common/filters/type-orm-exceptions/type-orm-exceptions.filter.ts` (`event: 'db.exception'`)
- **Interfaces**: Each accepts `constructor(private readonly logger: StructuredLoggerService)`.
- **Reuses**: `stripQueryString` from `src/common/interceptors/logging/logging.interceptor.ts`
- **Key details**: Preserve exact thrown exceptions (`ForbiddenException`, `UnprocessableEntityException`, `ConflictException('Duplicate record')`, `BadRequestException(driverError.message)`). Guard against empty `ZodError.errors` and missing `QueryFailedError.driverError`.

### 8. Audit Event Emitters

- **Purpose**: Emit the 7 required `category: 'audit'` entries with zero secrets or PII.
- **Locations**:
  - `src/auth/auth.controller.ts` (inject `@Optional() private readonly structuredLogger?: StructuredLoggerService`):
    - `auth.login` (`success` with `target_user_id`, `auth_method: 'password' | 'otp'`)
    - `auth.login` (`failure` with `reason: 'invalid_credentials'` — identical across all 4 failure branches per `AD-004`)
    - `auth.forgot_password_requested` (`success` — identical across absent/inactive/active per `AD-004`)
    - `auth.password_changed` (`success` with `target_user_id`, `auth_method: 'password' | 'otp'`)
  - `src/user/user.service.ts` (inject `@Optional() private readonly structuredLogger?: StructuredLoggerService`):
    - `user.created` (`success` with `target_user_id`, `assigned_role`)
    - `user.role_changed` (`success` with `target_user_id`, `new_role`, optional `previous_role`) — only when `column === 'role'` and `affected > 0`
    - `user.deleted` (`success` with `target_user_id`) — only when `affected > 0`
  - `src/user/user.controller.ts`: pass `response.data.role` as optional `previousRole` argument to `userService.patch(...)` when `patchUserDto.property === 'role'`.

---

## Data Models

```typescript
export type LogCategory = 'operational' | 'audit' | 'business';
export type LogOutcome = 'success' | 'failure';
export type EffectiveLogLevel = LogLevel | 'fatal';

export type Actor =
  | { type: 'anonymous' }
  | { type: 'system'; id: string }
  | { type: 'user'; id: string; role: string; auth_method: 'jwt_cookie' };

export interface RequestContext {
  request_id: string;
  correlation_id: string;
  service: string;
  environment: string;
  origin: string | null;
  ip: string;
  actor: Actor;
}

export interface LogEntry {
  timestamp: string;
  level: EffectiveLogLevel;
  service: string;
  environment: string;
  category: LogCategory;
  context: string;
  message: unknown;
  event?: string;
  outcome?: LogOutcome;
  request_id?: string;
  correlation_id?: string;
  origin?: string | null;
  ip?: string;
  actor?: Actor;
  [key: string]: unknown;
}
```

**Relationships**: No database schema changes or migrations. `RequestContext` lives transiently in `AsyncLocalStorage` per request or `runWithContext()` call.

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
| --- | --- | --- |
| Missing/invalid `SERVICE_NAME`, `NODE_ENV`, `TRUST_PROXY`, `DB_LOGGING` at boot | `validateEnv` throws naming invalid keys without secret values | Process exits fast before accepting traffic |
| `BigInt` or circular reference in log payload | `JSON.stringify` replacer converts `bigint` to decimal string; `WeakSet` replaces cycles with `'[Circular]'` | Log emission never throws or crashes the request |
| Guard rejection (`401`, `403`, `429`) | `onResponse` still fires and emits single `warn` access log with `actor: anonymous` | Unchanged HTTP error response; full audit trail |
| `JwtExceptionsFilter` / `ZodExceptionsFilter` / `TypeOrmExceptionsFilter` triggered concurrently | Zero instance state; local variables + `stripQueryString` + `StructuredLoggerService.warn` | Identical HTTP status/body; zero cross-request log corruption |
| Empty `ZodError.errors` or missing `QueryFailedError.driverError` | Null-safe access falls back to `'Validation failed'` / skips `driverError.code` branch | No unhandled `TypeError` inside filter |
| `AppDataSource` used in CLI without `DB_LOGGING` | Defaults to `false` (zero plain-text SQL on stdout) | Clean CLI behavior; API boot strictly requires `DB_LOGGING` |

---

## Risks & Concerns

| Concern | Location (file:line) | Impact | Mitigation |
| --- | --- | --- | --- |
| `AuthGuard` stores request on singleton instance | `src/auth/auth.guard.ts:23` | Concurrent requests overwrite `this.request`, risking token/user mix-up | Replace with local `const request` inside `canActivate` (`OBS-08`, T12) |
| Mutable `msg` field on 3 exception filters | `src/common/filters/{jwt,zod,type-orm}-exceptions/*.ts` | Concurrent errors log wrong message in another request's log line | Remove instance fields, use local variables + DI `StructuredLoggerService` (`OBS-09`, T13–T15) |
| Raw `request.url` logged in exception filters | `src/common/filters/{jwt,zod,type-orm}-exceptions/*.ts` | Query-string secrets/tokens leak into multi-line `Logger.warn` | Apply `stripQueryString(request.url)` before logging (`OBS-09`, T13–T15) |
| TypeORM `logging: true` imported at module load in `AppModule` | `src/database/data-source.ts:16`, `src/app.module.ts:46` | Plain-text SQL breaks NDJSON; `ConfigModule.validateEnv` runs after static import | Replace with `TypeOrmNdjsonLogger` in `data-source.ts` and switch `AppModule` to `TypeOrmModule.forRootAsync` (`OBS-03`, T9–T10) |
| `main.ts` constructs `FastifyAdapter` before `app.get(ConfigService)` | `src/main.ts:17-21` | Cannot read `TRUST_PROXY` from `ConfigService` when constructing `FastifyAdapter` | Import `'dotenv/config'` and call `validateEnv(process.env)` before `new FastifyAdapter({ trustProxy })` (`OBS-07`, T16) |
| Duplicate access log lines if `APP_INTERCEPTOR` stays enabled | `src/app.module.ts:58-61` | Every `2xx`/`5xx` emits two access log lines | Remove `APP_INTERCEPTOR` (`LoggingInterceptor`) from `AppModule` when enabling Fastify `onResponse` (`OBS-07`, T10) |
| `structured-logger.service.spec.ts` asserts `fatal` emits `level: 'error'` | `src/common/logging/structured-logger.service.spec.ts:75` | Existing M4 test fails once `fatal` is no longer degraded | Update that single assertion intentionally to `level: 'fatal'` (T6) |
| `UserService` and `AuthGuard` unit tests instantiate classes directly with fixed constructor arg counts | `src/user/user.service.spec.ts:44`, `src/auth/auth.guard.spec.ts:30` | Adding required constructor params breaks existing tests | Use `@Optional()` for new injected logger/context dependencies so Nest DI always injects them while keeping existing constructors compatible |

---

## Tech Decisions (only non-obvious ones)

| Decision | Choice | Rationale |
| --- | --- | --- |
| Access log ownership | Fastify `onRequest` + `onResponse` hooks (remove `APP_INTERCEPTOR`) | Nest interceptors never run when guards throw `401`/`403`/`429`; Fastify hooks guarantee one access log per request across all status codes |
| Request start timestamp storage | `WeakMap<FastifyRequest, bigint>` | Keeps `RequestContext` pure serializable metadata while avoiding extra properties on Fastify request objects |
| Canonical + M4 field coexistence | Emit `request_id`/`correlation_id`/`status_code`/`duration_ms` plus `requestId`/`statusCode`/`durationMs` on HTTP access logs | Satisfies `AD-011` canonical schema without breaking or weakening existing M4 `operations.e2e-spec.ts` assertions |
| `BigInt` handling | `JSON.stringify` replacer converting `bigint` → decimal string | Handles `BigInt` at any nesting depth (including inside `Error` custom fields) without mutating input objects |
| `audit()` emission level | `info` for `outcome: 'success'`, `warn` for `outcome: 'failure'` | Predictable `LOG_LEVEL` filtering and clean stdout/stderr separation without bypassing configured verbosity |
| `TypeOrmModule.forRootAsync` in `AppModule` | Inject `ConfigService` + `StructuredLoggerService` | Ensures in-request TypeORM query/error/slow logs automatically carry `AsyncLocalStorage` `request_id`, `correlation_id`, and `actor` |
| Static `validateEnv(process.env)` in `main.ts` | Load `dotenv/config` and validate before creating `FastifyAdapter` | Required so `trustProxy` is populated from validated `TRUST_PROXY` env var at adapter construction time (`AD-009`) |
