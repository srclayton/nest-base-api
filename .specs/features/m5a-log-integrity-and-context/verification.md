# m5a-log-integrity-and-context verification

**Verdict**: PASS (all round 1 findings closed in 8527be4)
**Proofs**: `proofs.md` at a4971e9
**Verifier**: independent sub-agent (author != verifier)

## Checks

| Check | Test | Holds |
| --- | --- | --- |
| C1 | `src/config/env.spec.ts` `parses SERVICE_NAME and NODE_ENV and rejects invalid values without exposing secrets` | yes |
| C2 | `src/config/env.spec.ts` `parses TRUST_PROXY and DB_LOGGING and rejects invalid values` | yes |
| C3 | `src/config/ci-workflow.spec.ts` `sets required non-secret CI env vars and generates ephemeral RS256 keys` | yes |
| C4 | `src/database/typeorm-ndjson.logger.spec.ts` `routes enabled TypeORM events as single-line NDJSON without raw parameters` | yes - closed in 8527be4 |
| C5 | `src/database/typeorm-ndjson.logger.spec.ts` `suppresses disabled levels and logs slow queries with duration_ms` | yes |
| C6 | `src/common/logging/structured-logger.service.spec.ts` `attaches service, environment, category, event, outcome, and active request context` | yes |
| C7 | `src/common/logging/structured-logger.service.spec.ts` `emits distinct fatal level to stderr regardless of LOG_LEVEL` | yes |
| C8 | `src/common/logging/structured-logger.service.spec.ts` `serializes bigint values as decimal strings` | yes |
| C9 | `src/common/logging/structured-logger.service.spec.ts` `recursively redacts all 18 sensitive keys case-insensitively` | yes |
| C10 | `src/common/logging/request-context.service.spec.ts` `isolates concurrent contexts and mutates active actor safely` | yes |
| C11 | `src/common/logging/request-logging.hooks.spec.ts` `binds ALS context and emits one monotonic access log across status codes` | yes |
| C12 | `src/auth/auth.guard.spec.ts` `isolates concurrent requests and sets PII-minimal actor only on active users` | yes |
| C13 | `src/common/filters/jwt-exceptions/jwt-exceptions.filter.spec.ts` `emits query-stripped structured JSON without mutable state` | yes |
| C14 | `src/common/filters/zod-exceptions/zod-exceptions.filter.spec.ts` `emits query-stripped structured JSON and handles empty errors safely` | yes |
| C15 | `src/common/filters/type-orm-exceptions/type-orm-exceptions.filter.spec.ts` `emits query-stripped structured JSON and preserves mapped DB exceptions` | yes |
| C16 | `src/auth/auth.controller.spec.ts` `emits PII-free audit events for login, forgotPassword, and changePassword` | yes |
| C17 | `src/user/user.service.spec.ts` `emits PII-free audit events on create, affected role change, and affected delete` | yes |
| C18 | `test/log-integrity.e2e-spec.ts` `emits valid single-line NDJSON with context, single guard rejection logs, and all seven audit events` | yes - closed in 8527be4 |

## Findings

| Finding | Evidence | Fix | Closed |
| --- | --- | --- | --- |
| `TypeOrmNdjsonLogger.logQueryError` leaks raw SQL bind parameters via `error.parameters` on `QueryFailedError`, violating OBS-03 AC 4 | `src/database/typeorm-ndjson.logger.ts:41-46` passes raw `error` to `StructuredLoggerService.emit`; `src/common/logging/structured-logger.service.ts:73-85` copies all enumerable own properties of `Error` and `parameters` is not in `SENSITIVE_KEYS`. TypeORM `QueryFailedError` (`node_modules/typeorm/error/QueryFailedError.js:17-24`) assigns `this.parameters` and `this.driverError` as own properties. Verified via in-memory probe against compiled `dist/`: `logQueryError(new QueryFailedError(sql, ['alice@example.com', 'secret-param-value-123'], pgErr), ...)` emitted `"parameters":["alice@example.com","secret-param-value-123"]` inside `entry.error`. C4 (`src/database/typeorm-ndjson.logger.spec.ts:49-53`) only passes `new Error('syntax error')`, and C18 (`test/log-integrity.e2e-spec.ts:394`) only asserts top-level `not.toHaveProperty('parameters')`. | Sanitize `error` in `TypeOrmNdjsonLogger.logQueryError` (or explicitly strip `parameters`/`driverError.parameters`) before emitting—keeping only safe metadata such as `name`, `message`, `code`, and optional `stack`—and add a `QueryFailedError` assertion in `typeorm-ndjson.logger.spec.ts` (C4) and recursive/nested `parameters` assertion in `test/log-integrity.e2e-spec.ts` (C18). | 8527be4 |
| `TypeOrmNdjsonLogger.logQueryError` leaks raw Postgres PII via `error.detail` and `error.driverError.detail` (e.g., `Key (email)=(alice@example.com) already exists.`) on `23505` errors, masked by an exclusion in C18 | `src/database/typeorm-ndjson.logger.ts:41-46` passes the raw `QueryFailedError`, whose `driverError` and copied own property `detail` carry Postgres free-text constraint details (`Key (email)=(...) already exists.`). Verified via in-memory probe against compiled `dist/`: both `entry.error.detail` and `entry.error.driverError.detail` emitted `Key (email)=(alice@example.com) already exists.`. `test/log-integrity.e2e-spec.ts:370-372` explicitly excludes `entry.event !== 'db.query_error'` from its email leakage check, hiding this leak on the real `PATCH /user/:id` duplicate-email error. | In `TypeOrmNdjsonLogger.logQueryError`, omit `detail` and raw `driverError` (emit only sanitized `{ name, message, code, stack }`), and remove the `entry.event !== 'db.query_error'` bypass in `test/log-integrity.e2e-spec.ts:370-372` so zero-email leakage is asserted across the entire NDJSON stream. | 8527be4 |
