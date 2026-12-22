# M5a — Log Integrity & Request Context Specification

**Approved**: 2026-12-21 - user: "Pode iniciar, seguindo o /tlc-spec-driven . Siga a mesma premissa anterior, você é o orquestrador e deve realizar a task inteira utilizando sub-agents."

## Problem Statement

M4 introduced structured JSON logging and `x-request-id` correlation, but four integrity gaps prevent log collectors from parsing or trusting the stream in production: TypeORM `logging: true` emits plain-text SQL onto `stdout` breaking NDJSON; no `AsyncLocalStorage` request context attaches `correlation_id`, `service`, `environment`, `origin`, `ip`, or PII-minimal `actor` to downstream logs; `AuthGuard` and three legacy exception filters hold mutable singleton state across concurrent requests and emit multi-line plain-text warnings containing raw query strings; and `Date.now()` durations can go negative under clock drift while guard-rejected `401`/`403`/`429` responses bypass `LoggingInterceptor`. M5a closes every gap with zero new npm dependencies, conforming to `AD-009` and `AD-011`.

## Goals

- [ ] Every API and TypeORM log line emitted to `stdout`/`stderr` is valid single-line NDJSON enriched with `service`, `environment`, `category`, and active request context (`request_id`, `correlation_id`, `origin`, `ip`, `actor`).
- [ ] Every HTTP request—including `401`, `403`, and `429` rejected by guards—produces exactly one structured access log line with monotonic `duration_ms >= 0` and query-stripped `path`.
- [ ] Zero mutable request-scoped fields remain on `AuthGuard`, `JwtExceptionsFilter`, `ZodExceptionsFilter`, or `TypeOrmExceptionsFilter`.
- [ ] All seven required security/domain audit events emit with `category: 'audit'` and zero secrets or PII.

## Out of Scope

Explicitly excluded. Documented to prevent scope creep.

| Feature | Reason |
| --- | --- |
| Multi-stage `Dockerfile`, Compose `json-file` log rotation, Grafana Loki + Alloy | Scheduled for M5b (`m5b-container-log-pipeline`) |
| `src/database/seeds/admin.seed.ts` CLI output refactoring | CLI script is out of scope per `ROADMAP.md` M5a; `AppDataSource` itself still uses `TypeOrmNdjsonLogger` |
| New npm dependencies (e.g., `pino`, `winston`, `nestjs-pino`) | Explicitly forbidden; M5a uses Node built-in `AsyncLocalStorage`, `process.hrtime.bigint()`, and existing `StructuredLoggerService` |
| External log shipping, retention policies, or alerting rules | Handled at container/collector layer in M5b |
| Schema migrations or database table for audit logs | Audit logs emit exclusively as single-line NDJSON to `stdout`/`stderr` per `AD-011` |
| Changes to authentication/authorization business logic or HTTP response bodies | M5a preserves existing HTTP status codes, bodies, and `AD-004` enumeration safety |

---

## Assumptions & Open Questions

Every ambiguity is resolved or recorded here - nothing is left silently unclear.

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| `TRUST_PROXY` parsing format | Strict trimmed `'true'` or `'false'` strings parsed to `boolean`; rejects missing, empty, `'1'`, `'0'`, `'yes'`, `'TRUE'` | Matches existing strict enum style of `LOG_LEVEL` in `src/config/env.ts` | y |
| `DB_LOGGING` parsing format | Trimmed `'false'` or `'none'` → `false`, or comma-separated subset of `query,error,schema,warn,info,log,migration` → `TypeOrmLogLevel[]`; rejects empty, unknown tokens, or mixing `false`/`none` with levels | Covers all TypeORM v0.3 `LogLevel` values cleanly while keeping `.env` explicit (`AD-009`) | y |
| `LOG_LEVEL` env enum vs `fatal` output | Keep `LOG_LEVEL` env enum as `debug \| info \| warn \| error`; `fatal` is a distinct output level with rank `50` always emitted to `stderr` | Preserves existing `env.spec.ts` contract while ensuring `fatal` is never suppressed or degraded to `error` | y |
| Backward compatibility for M4 access log fields | Emit canonical snake_case fields (`request_id`, `correlation_id`, `status_code`, `duration_ms`, `method`, `path`, `origin`, `ip`, `actor`) alongside M4 aliases (`requestId`, `statusCode`, `durationMs`) on HTTP access logs | Keeps existing `test/operations.e2e-spec.ts` assertions green without weakening any M4 test | y |
| Updating `structured-logger.service.spec.ts` fatal assertion | Update the single existing test expectation for `logger.fatal(...)` from `level: 'error'` to `level: 'fatal'` | Required directly by M5a's distinct `fatal` level requirement; no test is weakened or skipped | y |
| TypeORM query parameter logging | Omit raw parameter values from `logQuery`/`logQueryError`/`logQuerySlow` and emit only `parameter_count` | Prevents password hashes, OTPs, emails, and tokens in SQL bind parameters from ever reaching logs | y |
| Access log levels by HTTP status | `< 400` → `info` (`stdout`), `400..499` → `warn` (`stderr`), `>= 500` → `error` (`stderr`) | Distinguishes client rejections (`401`/`403`/`429`) from `2xx` successes and `5xx` server failures | y |
| `audit()` log level & `LOG_LEVEL` interaction | `audit()` emits at `info` when `outcome === 'success'` and `warn` when `outcome === 'failure'`, with `category: 'audit'`, `event`, and `outcome` | Consistent with `StructuredLoggerService` level routing and standard `LOG_LEVEL=info` deployments | y |
| `AuthGuard` actor vs login audit `target_user_id` | `AuthGuard` sets `actor: { type: 'user', id: access.id, role: access.role, auth_method: 'jwt_cookie' }`; `auth.login` emits `target_user_id` and `auth_method: 'password' \| 'otp'` while request `actor` remains `anonymous` | Keeps `actor` strictly tied to `AuthGuard` JWT-cookie authentication while attributing login target cleanly | y |
| `AppDataSource` when `DB_LOGGING` is unset in CLI | `AppDataSource` uses `process.env.DB_LOGGING ? parseDbLogging(process.env.DB_LOGGING) : false` so CLI scripts never emit plain-text SQL; API boot strictly requires `DB_LOGGING` via `validateEnv` | Avoids crashing non-API scripts when `DB_LOGGING` is omitted while enforcing `AD-009` fail-fast on API boot | y |
| `NotFoundExceptionsFilter` changes | Leave untouched | Already stateless with zero `Logger` calls; HTTP 404 access log is now emitted by Fastify `onResponse` | y |
| `LoggingInterceptor` global registration | Remove `APP_INTERCEPTOR` (`LoggingInterceptor`) from `AppModule`; keep the file and its exported `resolveRequestId`/`stripQueryString` helpers for reuse | Eliminates duplicate access log lines once Fastify `onRequest`/`onResponse` owns HTTP access logging | y |

**Open questions:** none - all resolved or logged above.

---

## Implicit-Requirement Dimensions Sweep

| Dimension | Resolution |
| --- | --- |
| Input validation & bounds | Covered by `OBS-01`, `OBS-02` (env validation), `OBS-07` (`x-request-id`/`x-correlation-id` regex `^[A-Za-z0-9_-]{1,128}$`) |
| Failure / partial-failure states | Covered by `OBS-03` (`logQueryError`), `OBS-05` (`BigInt`/circular/`Error` safe serialization), `OBS-09` (exception filter structured JSON logging) |
| Idempotency / retry / duplicate handling | Covered by `OBS-07` (exactly one access log per HTTP request; no duplicate interceptor + hook emission) |
| Auth boundaries & rate limits | Covered by `OBS-06` (PII-minimal `actor` only after active user verification in `AuthGuard`), `OBS-07` (`401`/`403`/`429` access logs), `OBS-10` (enumeration-safe `auth.login` failure and `auth.forgot_password_requested` per `AD-004`) |
| Concurrency / ordering | Covered by `OBS-06` (`AsyncLocalStorage` isolation across concurrent requests), `OBS-08` (`AuthGuard` local `request`), `OBS-09` (stateless exception filters) |
| Data lifecycle / expiry | N/A because M5a emits ephemeral single-line NDJSON to `stdout`/`stderr`; retention policies belong to M5b (`AD-011`) |
| Observability | Core feature (`OBS-01` through `OBS-10`) |
| External-dependency failure | Covered by `OBS-03` (TypeORM query error/slow query NDJSON logging without raw parameters); Redis fallback logging already implemented in M3 |
| State-transition integrity | Covered by `OBS-06` (`actor` transitions from `anonymous` to `user` only on verified active JWT cookie) and `OBS-10` (audit events emitted only after the operation succeeds or is rejected/accepted) |

---

## User Stories

### P1: Operational Environment Configuration ⭐ MVP

**User Story**: As a platform operator, I want `SERVICE_NAME`, `NODE_ENV`, `TRUST_PROXY`, and `DB_LOGGING` validated at boot and documented in `.env.example` so that every environment explicitly configures log identity, proxy trust, and database log verbosity (`AD-009`).

**Why P1**: Every downstream M5a component (`StructuredLoggerService`, `FastifyAdapter`, `TypeOrmNdjsonLogger`) depends on these validated values.

**Acceptance Criteria**:

1. WHEN `validateEnv` receives valid `SERVICE_NAME` (non-empty trimmed string) and `NODE_ENV` (`development`, `test`, or `production`) THEN the system SHALL return the trimmed string values.
2. IF `SERVICE_NAME` or `NODE_ENV` is missing, empty, whitespace-only, or outside the allowed `NODE_ENV` enum THEN the system SHALL throw an error naming the invalid key without exposing any secret values.
3. WHEN `validateEnv` receives `TRUST_PROXY` equal to trimmed `'true'` or `'false'` THEN the system SHALL parse it to boolean `true` or `false` respectively.
4. IF `TRUST_PROXY` is missing or not trimmed `'true'` or `'false'` THEN the system SHALL throw an error naming `TRUST_PROXY` without exposing any secret values.
5. WHEN `validateEnv` receives `DB_LOGGING` equal to trimmed `'false'`, `'none'`, or a comma-separated list of valid TypeORM levels (`query`, `error`, `schema`, `warn`, `info`, `log`, `migration`) THEN the system SHALL parse it to `false` or a deduplicated array of those levels.
6. IF `DB_LOGGING` is missing, empty, contains an unknown token, or mixes `false`/`none` with log levels THEN the system SHALL throw an error naming `DB_LOGGING` without exposing any secret values.
7. The repository SHALL document `SERVICE_NAME`, `NODE_ENV`, `TRUST_PROXY`, and `DB_LOGGING` in `.env.example`, configure safe test defaults (`SERVICE_NAME=nest-base-api`, `NODE_ENV=test`, `TRUST_PROXY=false`, `DB_LOGGING=false`) in `test/support/database.ts`, and include all four variables in `.github/workflows/ci.yml`.

**Independent Test**: Run `yarn test --runInBand src/config/env.spec.ts src/config/ci-workflow.spec.ts` and verify valid parsing, rejection errors without secret leakage, and CI workflow key coverage.

---

### P1: NDJSON Integrity & TypeORM Logger Adapter ⭐ MVP

**User Story**: As a log collector operator, I want all TypeORM database logs routed through `StructuredLoggerService` as single-line NDJSON controlled by `DB_LOGGING` so that SQL output never corrupts the JSON stream or leaks bind parameters.

**Why P1**: TypeORM `logging: true` currently writes plain-text SQL directly to `stdout`, breaking NDJSON parsing for every container collector.

**Acceptance Criteria**:

1. The `TypeOrmNdjsonLogger` SHALL implement TypeORM's `Logger` interface and route `logQuery`, `logQueryError`, `logQuerySlow`, `logSchemaBuild`, `logMigration`, and `log` exclusively through `StructuredLoggerService` as single-line NDJSON with `category: 'operational'` and `context: 'TypeORM'`.
2. WHEN `DB_LOGGING` enables a level (`query`, `error`, `schema`, `warn`, `info`, `log`, `migration`), THEN `TypeOrmNdjsonLogger` SHALL emit only events matching the enabled levels (and `logQuerySlow` at `warn` level with numeric `duration_ms`).
3. WHILE `DB_LOGGING` is `false` or omits a level, `TypeOrmNdjsonLogger` SHALL suppress the corresponding TypeORM log calls without writing plain text to `stdout` or `stderr`.
4. WHEN `TypeOrmNdjsonLogger` logs `logQuery`, `logQueryError`, or `logQuerySlow` with bind parameters THEN the system SHALL omit raw parameter values and include only `parameter_count`.
5. The `AppDataSource` (`src/database/data-source.ts`) and `TypeOrmModule` (`src/app.module.ts`) SHALL NOT set `logging: true` and SHALL register `TypeOrmNdjsonLogger` configured from `DB_LOGGING` (with `AppModule` passing the DI-managed `StructuredLoggerService` so in-request DB logs inherit `AsyncLocalStorage` context).

**Independent Test**: Run `yarn test --runInBand src/database/typeorm-ndjson.logger.spec.ts` and execute an e2e database query verifying every emitted `stdout`/`stderr` line parses as valid single-line JSON with zero plain-text SQL.

---

### P1: Hardened Structured Logger ⭐ MVP

**User Story**: As an SRE, I want every emitted log line to carry `service`, `environment`, `category`, distinct `fatal` level, `BigInt`-safe JSON serialization, and expanded secret/PII redaction so that logs never crash the serializer, hide fatal failures, or leak sensitive data.

**Why P1**: Directly enforces `AD-011` schema, `BigInt` safety, fatal severity fidelity, and LGPD/secret redaction across all emitted logs.

**Acceptance Criteria**:

1. The `StructuredLoggerService` SHALL include `timestamp` (ISO-8601), `level`, `service`, `environment`, `category` (`operational`, `audit`, or `business`; default `operational`), `context`, and `message` on every emitted line, preserving optional `event` and `outcome` (`success` or `failure`) when supplied in metadata.
2. WHILE an `AsyncLocalStorage` request context is active, `StructuredLoggerService` SHALL automatically attach `request_id`, `correlation_id`, `origin`, `ip`, and `actor` (and prefer the store's `service` and `environment`) to every emitted line.
3. WHEN `logger.fatal(...)` is called THEN `StructuredLoggerService` SHALL emit `level: 'fatal'` to `stderr` (never degraded to `'error'`), even when configured `LOG_LEVEL` is `'error'`.
4. WHEN a log message or metadata contains a `bigint` value at any nesting depth THEN `StructuredLoggerService` SHALL serialize it as a decimal string without throwing a `TypeError`.
5. The `StructuredLoggerService` SHALL recursively and case-insensitively redact all 18 `SENSITIVE_KEYS` (`password`, `newpassword`, `authorization`, `cookie`, `set-cookie`, `accesstoken`, `refreshtoken`, `access_token`, `refresh_token`, `otp`, `token`, `secret`, `apikey`, `x-api-key`, `sessionid`, `email`, `cpf`, `cnpj`) to `'[REDACTED]'` across objects, arrays, and `Error` custom properties.

**Independent Test**: Run `yarn test --runInBand src/common/logging/structured-logger.service.spec.ts` verifying required fields, `fatal` routing to `stderr`, `BigInt` serialization, all 18 redacted keys, and active context enrichment.

---

### P1: Request Context & Fastify Lifecycle Hooks ⭐ MVP

**User Story**: As a backend engineer, I want `AsyncLocalStorage` request context bound in Fastify's `onRequest` hook and a single monotonic access log emitted in `onResponse` so that every log in a request—including `401`, `403`, and `429` rejections—is correlated, attributed to a PII-minimal actor, and timed safely.

**Why P1**: Closes missing context on guard rejections, negative `Date.now()` durations, duplicate access logging, and spoofable `x-forwarded-for` IPs.

**Acceptance Criteria**:

1. The `RequestContextService` SHALL expose `runWithContext(context, fn)`, `getContext()`, and `setActor(actor)` backed by Node's `AsyncLocalStorage`, supporting `{ type: 'anonymous' }`, `{ type: 'system', id }`, and `{ type: 'user', id, role, auth_method: 'jwt_cookie' }` without `username`, `name`, or `email`.
2. WHEN a Fastify HTTP request enters `onRequest` THEN the system SHALL resolve `x-request-id` and `x-correlation-id` using `^[A-Za-z0-9_-]{1,128}$` (trimmed; generating UUID v4 for invalid/missing `x-request-id`, falling back to `request_id` for invalid/missing `x-correlation-id`), echo both response headers, record `process.hrtime.bigint()` start time, and bind `RequestContextService` with `actor: { type: 'anonymous' }` for the full request lifecycle.
3. WHEN a Fastify HTTP response finishes in `onResponse` THEN the system SHALL emit exactly one structured NDJSON access log line (`context: 'HTTP'`, `category: 'operational'`, `event: 'http.request'`)—including for `401`, `403`, and `429` responses rejected by guards—with monotonic `duration_ms >= 0`, query-stripped `path`, canonical fields (`request_id`, `correlation_id`, `method`, `path`, `status_code`, `duration_ms`, `origin`, `ip`, `actor`, `outcome`), and M4 aliases (`requestId`, `statusCode`, `durationMs`).
4. The HTTP access log SHALL emit at `info` to `stdout` for status `< 400`, `warn` to `stderr` for status `400..499`, and `error` to `stderr` for status `>= 500`.
5. The `AppModule` SHALL NOT register `LoggingInterceptor` as `APP_INTERCEPTOR`, preventing duplicate access log lines per request.
6. The `FastifyAdapter` in `src/main.ts` and `test/support/database.ts` SHALL configure `trustProxy` from the validated `TRUST_PROXY` env var so `x-forwarded-for` is ignored when `TRUST_PROXY=false` and honored when `TRUST_PROXY=true`.

**Independent Test**: Run `yarn test --runInBand src/common/logging/request-context.service.spec.ts src/common/logging/request-logging.hooks.spec.ts` and e2e assertions covering `200`, `401`, `403`, `429`, `trustProxy: false` vs `true`, and single access log emission.

---

### P1: Concurrency & Exception Filter Safety ⭐ MVP

**User Story**: As a security engineer, I want `AuthGuard` and the three legacy exception filters to hold zero mutable request-scoped state and emit single-line query-stripped structured JSON so that concurrent requests never cross-contaminate user identity or leak query-string secrets in multi-line plain-text logs.

**Why P1**: Fixes an active concurrency race condition in `AuthGuard` and three plain-text multi-line log leaks in exception filters.

**Acceptance Criteria**:

1. The `AuthGuard` SHALL store `request` exclusively as a local variable inside `canActivate` (no `this.request` field) so overlapping async calls with different tokens preserve each request's own `request.user` and `AsyncLocalStorage` actor.
2. WHEN `AuthGuard` verifies an active user THEN `AuthGuard` SHALL call `requestContext.setActor({ type: 'user', id: access.id, role: access.role, auth_method: 'jwt_cookie' })` without setting `username`, `name`, or `email`.
3. IF `AuthGuard` rejects a request (missing token, invalid token, absent user, or inactive user) THEN `AuthGuard` SHALL NOT call `setActor`, leaving the request actor as `{ type: 'anonymous' }`.
4. The `JwtExceptionsFilter`, `ZodExceptionsFilter`, and `TypeOrmExceptionsFilter` SHALL hold zero mutable `msg` instance fields, accept `StructuredLoggerService` via constructor injection, strip query strings from `request.url` before logging, emit single-line NDJSON (`warn` level) with `category: 'operational'`, and preserve all existing HTTP exceptions (`ForbiddenException`, `UnprocessableEntityException`, `ConflictException`, `BadRequestException`).

**Independent Test**: Run unit tests for `AuthGuard` (overlapping async `canActivate` calls) and all three exception filters (concurrent invocations + query-string stripping + structured JSON output).

---

### P2: Security & Domain Audit Events

**User Story**: As a security auditor, I want key authentication and user-management actions emitted as structured `category: 'audit'` entries without passwords, OTPs, emails, usernames, names, or tokens so that every privileged change and auth event is traceable.

**Why P2**: Completes M5a audit observability built directly on top of the P1 logger and request context foundation.

**Acceptance Criteria**:

1. WHEN `POST /auth/login` succeeds THEN the system SHALL emit a structured audit log with `category: 'audit'`, `event: 'auth.login'`, `outcome: 'success'`, `target_user_id: user.id`, and `auth_method: 'password' | 'otp'`, containing no password, OTP, email, username, or token.
2. WHEN `POST /auth/login` fails (absent user, inactive user, invalid password, or invalid/expired OTP) THEN the system SHALL emit an enumeration-safe audit log with `category: 'audit'`, `event: 'auth.login'`, `outcome: 'failure'`, and `reason: 'invalid_credentials'`, identical across all failure branches (`AD-004`).
3. WHEN `POST /auth/forgotPassword` accepts a valid request (whether the user exists, is inactive, or does not exist) THEN the system SHALL emit an enumeration-safe audit log with `category: 'audit'`, `event: 'auth.forgot_password_requested'`, and `outcome: 'success'`, containing no `value`, `email`, `username`, or OTP (`AD-004`).
4. WHEN `POST /auth/changePassword` succeeds THEN the system SHALL emit a structured audit log with `category: 'audit'`, `event: 'auth.password_changed'`, `outcome: 'success'`, `target_user_id: user.id`, and `auth_method: 'password' | 'otp'`, inheriting the authenticated `actor` from `AsyncLocalStorage` and containing no passwords or OTPs.
5. WHEN `UserService.create` persists a new user THEN the system SHALL emit a structured audit log with `category: 'audit'`, `event: 'user.created'`, `outcome: 'success'`, `target_user_id: user.id`, and `assigned_role: user.role`, containing no `name`, `email`, `username`, or `password`.
6. WHEN `UserService.patch` updates a user's `role` (`affected > 0`) THEN the system SHALL emit a structured audit log with `category: 'audit'`, `event: 'user.role_changed'`, `outcome: 'success'`, `target_user_id: id`, `new_role: value`, and optional `previous_role` when passed by `UserController.update`.
7. WHEN `UserService.remove` soft-deletes a user (`affected > 0`) THEN the system SHALL emit a structured audit log with `category: 'audit'`, `event: 'user.deleted'`, `outcome: 'success'`, and `target_user_id: id`.

**Independent Test**: Run `yarn test --runInBand src/auth/auth.controller.spec.ts src/user/user.service.spec.ts` and `test/log-integrity.e2e-spec.ts` asserting all seven audit events emit with `category: 'audit'`, expected `event`/`outcome`, PII-minimal `actor`, and zero leaked secrets or PII.

---

## Edge Cases

- IF `x-request-id` or `x-correlation-id` contains CRLF (`\r\n`), spaces, slashes, exceeds `128` characters, is empty, or is passed as a header array THEN the system SHALL reject it (generating a UUID v4 for `x-request-id`, or falling back to the resolved `request_id` for `x-correlation-id`).
- IF `x-request-id` is valid after trimming whitespace (`'  req_123  '`) THEN the system SHALL return and log the trimmed value `'req_123'`.
- IF a request includes `origin` header as a string array or empty/whitespace string THEN the system SHALL store `origin: null`.
- IF `ZodError.errors` is empty inside `ZodExceptionsFilter` THEN the system SHALL avoid throwing a `TypeError` and log/throw `'Validation failed'`.
- IF `QueryFailedError.driverError` is missing or lacks `.code` inside `TypeOrmExceptionsFilter` THEN the system SHALL log the sanitized error cleanly without throwing a `TypeError`.
- WHEN `runWithContext` executes outside HTTP (e.g., internal job/CLI with `actor: { type: 'system', id: 'scheduler' }`) THEN `StructuredLoggerService` SHALL attach that `system` actor without inventing a user ID.
- IF `meta` contains reserved keys (`timestamp`, `level`, `context`, `message`, `service`, `environment`) THEN `StructuredLoggerService` SHALL ignore those overrides while permitting `category`, `event`, and `outcome`.
- WHEN `StructuredLoggerService.audit` logs a failed login with `meta` accidentally including `email` or `password` THEN recursive redaction SHALL replace those values with `'[REDACTED]'`.
- IF a user `patch` for `role` or `remove` affects `0` database rows THEN `UserService` SHALL NOT emit `user.role_changed` or `user.deleted`.
- WHEN `POST /user` fails validation or returns `409 Conflict` THEN `UserService.create` SHALL NOT emit `user.created`.

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| OBS-01 | P1: Operational Environment Configuration (`SERVICE_NAME`, `NODE_ENV`) | Phase 1 | Pending |
| OBS-02 | P1: Operational Environment Configuration (`TRUST_PROXY`, `DB_LOGGING`, `.env.example`, CI, test defaults) | Phase 1 | Pending |
| OBS-03 | P1: NDJSON Integrity & TypeORM Logger Adapter | Phase 2 | Pending |
| OBS-04 | P1: Hardened Structured Logger (envelope, context enrichment, distinct `fatal`) | Phase 2 | Pending |
| OBS-05 | P1: Hardened Structured Logger (`BigInt` safety & 18 `SENSITIVE_KEYS`) | Phase 2 | Pending |
| OBS-06 | P1: Request Context via `AsyncLocalStorage` (`RequestContextService` & PII-minimal `actor`) | Phase 1 / Phase 3 | Pending |
| OBS-07 | P1: Fastify `onRequest`/`onResponse` hooks, monotonic `duration_ms`, `trustProxy`, no duplicates | Phase 3 | Pending |
| OBS-08 | P1: `AuthGuard` singleton race fix & actor binding | Phase 3 | Pending |
| OBS-09 | P1: Exception filters statelessness & structured query-stripped JSON | Phase 3 | Pending |
| OBS-10 | P2: Seven `category: 'audit'` events without secrets/PII | Phase 4 | Pending |

**Coverage:** 10 total, 10 mapped to tasks, 0 unmapped.

---

## Sources

- `ROADMAP.md` - M5a milestone scope and exit criteria
- `.specs/STATE.md` (`AD-004`, `AD-007`, `AD-009`, `AD-011`) - active project-level architectural decisions
- `AGENTS.md` - stack, test conventions, and branching rules

---

## Success Criteria

- [ ] `yarn build && yarn typecheck && yarn lint:check` exits `0`.
- [ ] All unit tests (`yarn test --runInBand`) and e2e tests (`yarn test:e2e --runInBand`) pass, including all pre-existing M1–M4 tests (with only the intentional `fatal` assertion update in `structured-logger.service.spec.ts`).
- [ ] Every line written to `stdout`/`stderr` during `test/log-integrity.e2e-spec.ts` parses as valid single-line JSON with zero plain-text SQL or multi-line `Logger.warn` output.
- [ ] `401`, `403`, and `429` responses each produce exactly one access log entry with `request_id`, `correlation_id`, `duration_ms >= 0`, `actor`, and query-stripped `path`.
- [ ] All seven audit events emit with `category: 'audit'` and contain zero passwords, OTPs, emails, usernames, names, or tokens.
