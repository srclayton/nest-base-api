# M4 — Operations Specification

**Approved**: 2026-12-21 - user: "Você está autorizado a iniciar imediatamente o desenvolvimento dos módulos M3 e M4, sem necessidade de aguardar novas confirmações ou autorizações minhas."

## Problem Statement

Before a project forked from `nest-base-api` can deploy to production, operators need reliable liveness and readiness probes, machine-parseable logs with request tracing and secret redaction, and automated CI checks on every push and pull request. Currently the API has no `/health` or `/health/ready` endpoints, emits unstructured text logs without correlation IDs or secret redaction via `LoggingInterceptor`, and has no `.github/workflows/ci.yml` pipeline. Implementing M4 closes the Operations milestone defined in `ROADMAP.md` while keeping zero new npm dependencies and conforming to `AD-007` and `AD-009`.

## Goals

- [ ] Expose `GET /health` (liveness, no DB query) and `GET /health/ready` (readiness, bounded `SELECT 1` via `HEALTH_CHECK_TIMEOUT_MS`), both exempt from `RateLimitGuard` so orchestrator probes never receive HTTP `429`.
- [ ] Emit single-line structured JSON logs via `StructuredLoggerService` (zero new npm dependencies), filtered by `LOG_LEVEL`, with recursive case-insensitive secret redaction and `x-request-id` correlation on every HTTP request.
- [ ] Validate `LOG_LEVEL` and `HEALTH_CHECK_TIMEOUT_MS` fail-fast at boot via `src/config/env.ts` and document both keys in `.env.example` (`AD-009`).
- [ ] Provide a `.github/workflows/ci.yml` workflow running `yarn build`, `yarn typecheck`, `yarn lint:check`, `yarn test --runInBand`, and `yarn test:e2e --runInBand` against `postgres:16-alpine` on Node.js 22 with ephemeral RS256 test keys.

## Out of Scope

| Feature | Reason |
| --- | --- |
| Redis role cache and Redis-backed rate limiting | M3 (`feature/m3-scale-ready`) — handled on its own branch to avoid milestone bundling |
| Prometheus/OpenTelemetry metrics or distributed tracing exporters | Beyond M4 exit criteria (`ROADMAP.md`: health check, structured logs, CI) |
| External log aggregation SaaS integration (Datadog, Loki, ELK) | Deployment-specific; forked projects consume stdout/stderr JSON directly |
| New npm logging dependencies (`pino`, `winston`, `nestjs-pino`, `@nestjs/terminus`) | Explicitly excluded; implemented with Node.js built-ins and NestJS `LoggerService` |
| Automatic deployment, Docker image publishing, or release tagging in CI | CI validates build, lint, types, unit, and e2e only; deploy strategy belongs to forks |
| Rewriting existing `TypeOrmExceptionsFilter` error handling | Existing filter handles non-health DB exceptions; `HealthService` catches its own errors before any filter runs |

---

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Requirement ID prefix | `OPS-01` through `OPS-19` | Distinct from M3's `BASE-44+` IDs so merging M3 and M4 into `development` never collides | y |
| Health check rate-limit behavior | Decorate `GET /health` and `GET /health/ready` with `@SkipRateLimit()` checked in `RateLimitGuard` | Orchestrator liveness/readiness probes must never be throttled with HTTP `429` | y |
| Health check response shapes | `GET /health` returns `{ status: "ok", uptimeSeconds, timestamp }`; `GET /health/ready` returns `200` `{ status: "ok", checks: { database: "up" } }` or `503` `{ status: "error", checks: { database: "down" } }` | Clear Kubernetes/Docker-compatible contract that never leaks DB URLs, credentials, or stack traces | y |
| Health check timeout config | `HEALTH_CHECK_TIMEOUT_MS` required positive safe integer in `src/config/env.ts` (example `2000` in `.env.example`) | Satisfies `AD-009` and matches `positiveInt()` validation pattern in `src/config/env.ts` | y |
| Log level config | `LOG_LEVEL` required enum (`debug` \| `info` \| `warn` \| `error`) in `src/config/env.ts` (example `info` in `.env.example`) | Satisfies `AD-009`; single source of truth for severity threshold | y |
| Secret redaction key list | Case-insensitive exact match on `password`, `newPassword`, `authorization`, `cookie`, `set-cookie`, `accessToken`, `refreshToken`, `otp`, `token` replaced with `"[REDACTED]"` | Matches all sensitive auth/session fields present in this template | y |
| Request correlation ID rules | Reuse incoming `x-request-id` when it is a string whose trimmed value matches `^[A-Za-z0-9_-]{1,128}$`; otherwise generate `crypto.randomUUID()` | Prevents log injection and header injection while supporting upstream trace propagation | y |
| Access log path sanitization | Strip query string (`path = url.split('?')[0]`) before logging | Prevents leaking tokens or PII passed via query parameters | default |
| NestJS logger registration | Global `LoggerModule` + `bufferLogs: true` + `app.useLogger(logger)` in `main.ts`; `LoggingInterceptor` registered via `APP_INTERCEPTOR` in `AppModule` | Ensures both `main.ts` and `createTestApp()` emit structured logs and attach `x-request-id` with DI support | default |
| Local `.env` defaults for e2e tests | `test/support/database.ts` sets `LOG_LEVEL='info'` and `HEALTH_CHECK_TIMEOUT_MS='2000'` only when unset | Mirrors existing M2 handling for `EMAIL_USER`/`EMAIL_PASS` so e2e runs safely without mutating developer `.env` | default |
| CI workflow Node version & DB | Node.js 22 with Yarn cache (`yarn install --frozen-lockfile`) and `postgres:16-alpine` service with `pg_isready` health check | Current LTS Node and lightweight Postgres matching project PostgreSQL dependency | y |
| CI JWT key provisioning | Generate ephemeral RS256 keypairs with `openssl` in a CI step and export to `$GITHUB_ENV` | Satisfies `validateEnv` without committing private keys to git | y |
| CI structural test | Pure unit test `src/config/ci-workflow.spec.ts` parsing `.github/workflows/ci.yml` with zero extra npm deps | Guarantees CI config drift breaks `yarn test` without adding `js-yaml` | y |
| Standalone readiness test database | `esquadri_test_m4` (already set as `DB_TEST_DATABASE` in local `.env`) | Isolates M4 e2e runs from M3's parallel test database | y |

**Open questions:** none - all resolved or logged above.

---

## Implicit-Requirement Dimensions Sweep

| Dimension | Coverage |
| --- | --- |
| Input validation & bounds | `OPS-01` (`LOG_LEVEL` enum), `OPS-02` (`HEALTH_CHECK_TIMEOUT_MS` safe positive int), `OPS-12`/`OPS-13` (`x-request-id` pattern and max length 128) |
| Failure / partial-failure states | `OPS-06` (`GET /health/ready` `503` on DB error/timeout), `OPS-11` (safe circular/Error serialization), `OPS-15` (error access log and rethrow) |
| Idempotency / retry / duplicate handling | N/A because health checks are read-only `GET` probes and logging is append-only |
| Auth boundaries & rate limits | `OPS-07` (`@SkipRateLimit()` on `/health` and `/health/ready`); probes are intentionally unauthenticated for orchestrators |
| Concurrency / ordering | N/A because each request has an independent correlation ID and stateless JSON write; timer cleanup prevents dangling timeout handles |
| Data lifecycle / expiry | N/A because M4 persists no database records or migrations; log retention belongs to the runtime platform |
| Observability | `OPS-08`..`OPS-15` (structured JSON logger, level filtering, secret redaction, `x-request-id`, completion/error access logs) |
| External-dependency failure | `OPS-06` (PostgreSQL unreachable or slow beyond `HEALTH_CHECK_TIMEOUT_MS` yields `503` without secret leakage) |
| State-transition integrity | N/A because M4 introduces no domain state machines |

---

## User Stories

### P1: Operational Environment Configuration ⭐ MVP

**User Story**: As a platform operator, I want `LOG_LEVEL` and `HEALTH_CHECK_TIMEOUT_MS` validated at startup and documented in `.env.example`, so that misconfigured deployments fail fast before serving traffic.

**Why P1**: Enforces `AD-009` and supplies the runtime configuration required by logging and readiness checks.

**Acceptance Criteria**:

1. IF `LOG_LEVEL` is missing or not one of `debug`, `info`, `warn`, or `error` THEN the system SHALL throw an error from `validateEnv` naming `LOG_LEVEL` without exposing any secret environment variable values. <!-- unwanted-behavior -->
2. IF `HEALTH_CHECK_TIMEOUT_MS` is missing, zero, negative, non-integer, or exceeds `Number.MAX_SAFE_INTEGER` THEN the system SHALL throw an error from `validateEnv` naming `HEALTH_CHECK_TIMEOUT_MS` without exposing any secret environment variable values. <!-- unwanted-behavior -->
3. WHEN `LOG_LEVEL` is one of `debug`, `info`, `warn`, or `error` and `HEALTH_CHECK_TIMEOUT_MS` is a safe positive integer THEN the system SHALL parse and return `LOG_LEVEL` as a string literal and `HEALTH_CHECK_TIMEOUT_MS` as a number in `EnvConfig`. <!-- event-driven -->

**Independent Test**: Call `validateEnv` with valid operational keys, missing/invalid `LOG_LEVEL`, and missing/non-positive/unsafe `HEALTH_CHECK_TIMEOUT_MS`.

---

### P1: Health Check Endpoints ⭐ MVP

**User Story**: As a container orchestrator or operator, I want fast liveness and database-verified readiness endpoints that are exempt from rate limiting, so that unhealthy instances are restarted or removed from rotation safely.

**Why P1**: Core M4 deliverable required before production deployment.

**Acceptance Criteria**:

1. WHEN a client sends `GET /health` THEN the system SHALL return HTTP `200` with JSON `{ "status": "ok", "uptimeSeconds": <non-negative integer>, "timestamp": "<ISO-8601 string>" }` without executing any database query. <!-- event-driven -->
2. WHEN a client sends `GET /health/ready` and PostgreSQL responds to `SELECT 1` within `HEALTH_CHECK_TIMEOUT_MS` milliseconds THEN the system SHALL return HTTP `200` with JSON `{ "status": "ok", "checks": { "database": "up" } }`. <!-- event-driven -->
3. IF PostgreSQL fails or does not respond to `SELECT 1` within `HEALTH_CHECK_TIMEOUT_MS` milliseconds on `GET /health/ready` THEN the system SHALL return HTTP `503` with JSON `{ "status": "error", "checks": { "database": "down" } }` without leaking connection strings, credentials, hostnames, or stack traces. <!-- unwanted-behavior -->
4. WHILE a client IP has exhausted `RATE_LIMIT_GLOBAL_MAX` on other routes the system SHALL still allow `GET /health` and `GET /health/ready` without returning HTTP `429`. <!-- state-driven -->

**Independent Test**: Exhaust the global rate limit on `GET /`, then call `GET /health` and `GET /health/ready` (expecting `200`); stub `DataSource.query` to reject and to hang past `HEALTH_CHECK_TIMEOUT_MS` (expecting `503` with no leaked secrets).

---

### P1: Structured JSON Logging with Secret Redaction ⭐ MVP

**User Story**: As an operator reviewing production logs, I want single-line JSON log entries filtered by `LOG_LEVEL` with sensitive fields automatically redacted, so that logs are machine-parseable and never leak credentials or tokens.

**Why P1**: Eliminates unstructured text logs and protects secrets using zero new npm dependencies.

**Acceptance Criteria**:

1. The `StructuredLoggerService` SHALL emit single-line JSON objects containing `timestamp` (ISO-8601), `level` (`debug` \| `info` \| `warn` \| `error`), `context`, and `message` (plus any extra metadata), writing `debug` and `info` entries to `stdout` and `warn` and `error` entries to `stderr`. <!-- ubiquitous -->
2. WHILE `LOG_LEVEL` is set to a threshold (`debug` < `info` < `warn` < `error`) the `StructuredLoggerService` SHALL suppress log entries whose severity is strictly lower than the configured `LOG_LEVEL`. <!-- state-driven -->
3. WHEN log metadata contains keys matching `password`, `newPassword`, `authorization`, `cookie`, `set-cookie`, `accessToken`, `refreshToken`, `otp`, or `token` (case-insensitive) at any nesting depth within objects or arrays THEN the `StructuredLoggerService` SHALL replace their values with `"[REDACTED]"` before serializing. <!-- event-driven -->
4. IF log metadata contains circular object references or an `Error` instance THEN the `StructuredLoggerService` SHALL serialize the entry safely as single-line JSON without throwing, and `src/main.ts` SHALL bootstrap NestJS with `bufferLogs: true` and register `StructuredLoggerService` via `app.useLogger`. <!-- unwanted-behavior -->

**Independent Test**: Unit test `StructuredLoggerService` capturing `stdout`/`stderr` writes across all levels, deeply nested sensitive keys in mixed case, arrays, circular references, and `Error` objects.

---

### P1: Request Correlation ID and HTTP Access Logging ⭐ MVP

**User Story**: As an operator debugging an incident, I want every HTTP request to carry a safe `x-request-id` header and emit a single-line JSON access log with duration and status code, so that I can correlate logs across services.

**Why P1**: Replaces the legacy unstructured `LoggingInterceptor` and makes structured logs actionable per request.

**Acceptance Criteria**:

1. WHEN an incoming request includes a string `x-request-id` header whose trimmed value matches `^[A-Za-z0-9_-]{1,128}$` THEN the system SHALL reuse that trimmed value in the `x-request-id` response header and access log entry. <!-- event-driven -->
2. IF an incoming `x-request-id` header is absent, empty, an array, longer than 128 characters, or contains characters outside `[A-Za-z0-9_-]` THEN the system SHALL generate a UUID v4 via `crypto.randomUUID()` and attach it to the `x-request-id` response header and access log entry. <!-- unwanted-behavior -->
3. WHEN an HTTP request completes successfully THEN the `LoggingInterceptor` SHALL emit a single-line JSON `info` entry containing `timestamp`, `level: "info"`, `context: "HTTP"`, `message`, `requestId`, `method`, `path` (with query string stripped), `statusCode`, and `durationMs`. <!-- event-driven -->
4. IF an HTTP request throws an error THEN the `LoggingInterceptor` SHALL emit a single-line JSON `error` entry containing `timestamp`, `level: "error"`, `context: "HTTP"`, `message`, `requestId`, `method`, `path` (with query string stripped), `statusCode` (from `HttpException.getStatus()` or `500`), and `durationMs`, and rethrow the original error. <!-- unwanted-behavior -->

**Independent Test**: Send requests with no `x-request-id`, a valid `x-request-id`, and an invalid/oversized `x-request-id` (including newline/space and query parameters), asserting response headers and parsed JSON log lines on both `200` and error (`503`/`404`) paths.

---

### P1: Continuous Integration Workflow ⭐ MVP

**User Story**: As a maintainer, I want a GitHub Actions workflow validating build, types, lint, unit tests, and PostgreSQL e2e tests on every PR and push to `main` or `development`, so that regressions cannot land unnoticed.

**Why P1**: Final pillar of M4 in `ROADMAP.md` ("Health check, structured logs, CI").

**Acceptance Criteria**:

1. The `.github/workflows/ci.yml` file SHALL configure triggers for `push` to `main` and `development` and `pull_request` to `main` and `development`. <!-- ubiquitous -->
2. The `.github/workflows/ci.yml` file SHALL use Node.js 22 with Yarn caching, install dependencies with `yarn install --frozen-lockfile`, and provision a `postgres:16-alpine` service container with a `pg_isready` health check. <!-- ubiquitous -->
3. The `.github/workflows/ci.yml` file SHALL define explicit non-secret CI environment variables covering every required `validateEnv` key (including `LOG_LEVEL` and `HEALTH_CHECK_TIMEOUT_MS`) and generate ephemeral RS256 JWT test keypairs at runtime with `openssl` rather than committing private keys. <!-- ubiquitous -->
4. The `.github/workflows/ci.yml` file SHALL execute `yarn build`, `yarn typecheck`, `yarn lint:check`, `yarn test --runInBand`, and `yarn test:e2e --runInBand`. <!-- ubiquitous -->

**Independent Test**: Run `src/config/ci-workflow.spec.ts` to verify `.github/workflows/ci.yml` syntax/structure and all required triggers, runtime, service, env keys, and commands.

---

## Edge Cases

- IF `GET /health/ready` times out after `HEALTH_CHECK_TIMEOUT_MS` THEN `HealthService` SHALL clear the timeout handle in a `finally` block so no dangling timer leaks into Jest or Node.
- IF `x-request-id` contains `\r`, `\n`, spaces, slashes, or 129 characters THEN the system SHALL reject it and emit a fresh UUID v4 in the `x-request-id` response header and log entry.
- IF a request URL includes query parameters (e.g. `/health?token=secret-value`) THEN the access log `path` field SHALL equal `/health` without the query string.
- IF `StructuredLoggerService` receives nested arrays of objects or circular references containing sensitive keys (`Authorization`, `Set-Cookie`, `accessToken`, `refreshToken`, `password`, `newPassword`, `otp`, `token`) THEN the logger SHALL redact every matching value to `"[REDACTED]"` without throwing.
- IF `GET /health/ready` fails with a database error containing a connection string (`postgres://user:pass@host/db`) or password THEN the HTTP `503` response body SHALL contain only `{ "status": "error", "checks": { "database": "down" } }`.
- WHEN a client IP has already triggered HTTP `429` on `GET /` THEN subsequent `GET /health` and `GET /health/ready` requests from that same IP SHALL still return HTTP `200`.

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| OPS-01 | P1: Operational Environment Configuration | Phase 1 (T1) | Implemented |
| OPS-02 | P1: Operational Environment Configuration | Phase 1 (T1) | Implemented |
| OPS-03 | P1: Operational Environment Configuration | Phase 1 (T1, T2) | Implemented |
| OPS-04 | P1: Health Check Endpoints | Phase 3 (T8, T9) | Implemented |
| OPS-05 | P1: Health Check Endpoints | Phase 3 (T8, T9) | Implemented |
| OPS-06 | P1: Health Check Endpoints | Phase 3 (T8, T9) | Implemented |
| OPS-07 | P1: Health Check Endpoints | Phase 3 (T7) | Implemented |
| OPS-08 | P1: Structured JSON Logging with Secret Redaction | Phase 2 (T3) | Implemented |
| OPS-09 | P1: Structured JSON Logging with Secret Redaction | Phase 2 (T3) | Implemented |
| OPS-10 | P1: Structured JSON Logging with Secret Redaction | Phase 2 (T3) | Implemented |
| OPS-11 | P1: Structured JSON Logging with Secret Redaction | Phase 2 (T3, T5, T6) | Implemented |
| OPS-12 | P1: Request Correlation ID and HTTP Access Logging | Phase 2 (T4, T6) | Implemented |
| OPS-13 | P1: Request Correlation ID and HTTP Access Logging | Phase 2 (T4, T6) | Implemented |
| OPS-14 | P1: Request Correlation ID and HTTP Access Logging | Phase 2 (T4, T6) | Implemented |
| OPS-15 | P1: Request Correlation ID and HTTP Access Logging | Phase 2 (T4, T6) | Implemented |
| OPS-16 | P1: Continuous Integration Workflow | Phase 4 (T10) | Implemented |
| OPS-17 | P1: Continuous Integration Workflow | Phase 4 (T10) | Implemented |
| OPS-18 | P1: Continuous Integration Workflow | Phase 4 (T10) | Implemented |
| OPS-19 | P1: Continuous Integration Workflow | Phase 4 (T10) | Implemented |

**Coverage:** 19 total, 19 mapped to tasks, 0 unmapped.

---

## Sources

- `ROADMAP.md` - M4 exit criteria ("Health check, structured logs, CI")
- `.specs/STATE.md` - active architectural decisions (`AD-007`, `AD-009`)
- `AGENTS.md` - stack, commands, testing, and `.env` conventions
- `src/config/env.ts` & `.env.example` - existing Zod validation style and documented env keys
- `src/common/rate-limit/rate-limit.decorator.ts` & `rate-limit.guard.ts` - metadata-driven guard pattern

---

## Success Criteria

- [ ] `GET /health` and `GET /health/ready` return the specified `200`/`503` payloads, never leak secrets, and never return `429`.
- [ ] `StructuredLoggerService` and `LoggingInterceptor` emit single-line JSON logs with level filtering, recursive secret redaction, query-stripped `path`, and validated/generated `x-request-id`.
- [ ] Zero new npm dependencies added to `package.json` or `yarn.lock`.
- [ ] `.github/workflows/ci.yml` passes structural unit test checks covering all triggers, Node 22, Postgres 16 health check, env vars, ephemeral RSA key generation, and build/typecheck/lint/unit/e2e commands.
- [ ] `yarn build`, `yarn typecheck`, `yarn lint:check`, `yarn test --runInBand`, and `yarn test:e2e --runInBand` all exit 0 against PostgreSQL (`esquadri_test_m4`).
