# Roadmap

`nest-base-api` is a template. Each milestone is a shippable state of the base; a project forks from the latest one.

Milestones are built on `feature/<slug>` branches from `development` (see `AGENTS.md`). `main` moves only when a milestone is released.

| Milestone | State | Exit criteria |
| --- | --- | --- |
| **M0 — Foundation** | done | History restored, Yarn is the lockfile, `.specs/`, `AGENTS.md` and `ROADMAP.md` committed |
| **M1 — Safe to build on** | done | A non-admin cannot create, delete or promote users; a user edits only their own profile; an empty database migrates; a seeded admin can log in |
| **M2 — Hardened auth** | done | `role` is a controlled enum (`user`/`admin`), successful logins record `lastLoginAt` (`m2-enum-and-last-login`), responses are enumeration-safe (`AD-004`), OTPs expire via `OTP_TTL_MINUTES`, per-IP in-memory rate limits ran globally and on auth endpoints at M2 (`AD-005`, later superseded by M3 / `AD-010`), and runtime env vars are validated at boot (`AD-009`, `m2-hardened-auth`) |
| **M3 — Scale-ready** | done | The role is read from Redis with correct invalidation and a database fallback; rate limiting moves to Redis as primary store with in-memory fallback |
| **M4 — Operations** | done | Health check, structured logs, CI |
| **M5a — Log integrity & request context** | done | `AsyncLocalStorage` + Fastify `onRequest` hook (`request_id`, `correlation_id`, `origin`, `ip`, PII-minimal `actor`), `TRUST_PROXY`/`SERVICE_NAME`/`DB_LOGGING` in `.env` (`AD-009`), singleton race fixes in `AuthGuard` and exception filters, TypeORM NDJSON logger adapter (no plain-text SQL breaking NDJSON), monotonic `duration_ms` (`hrtime.bigint`), distinct `fatal` level, `category` (`operational`/`audit`/`business`), `BigInt`-safe serialization, and expanded secret/PII redaction (`AD-011`) |
| **M5b — Container log pipeline** | done | Multi-stage `Dockerfile`, Compose `api` service with `json-file` log rotation (`max-size`/`max-file`), and optional lightweight self-hosted Grafana Loki + Alloy Compose profile collecting container NDJSON streams with differentiated retention for `audit` vs `operational` (`AD-011`) |
| **M6 — Swagger/OpenAPI accuracy** | done | OpenAPI spec (`/api-json`) matches the live implementation: cookie security schemes declared, missing `@ApiCookieAuth()`/status codes (`200`, `401`, `403`, `422`, `429`, `503`) fixed, DTO schemas/enums/bounds aligned with Zod, accurate descriptions/examples (no stale `403`, soft-delete vs permanent delete, `422` vs `404`), headers (`Retry-After`, `x-request-id`, `x-correlation-id`) documented, unused DTOs cleaned up, and contract tests preventing drift |

## Completed Milestone Notes

- **M3 (`m3-scale-ready`)**: Completed. Introduced Redis for the `user:access:<id>` role cache (with database fallback and invalidation on role change/deactivation) and as the primary atomic Lua rate-limit store (with in-memory fallback, superseding `AD-005` via `AD-010`). Spec: [.specs/features/m3-scale-ready/](.specs/features/m3-scale-ready/).
- **M4 (`m4-operations`)**: Completed. Added liveness/readiness health endpoints, structured NDJSON logging baseline, and GitHub Actions CI. Spec: [.specs/features/m4-operations/](.specs/features/m4-operations/).
- **M5a (`m5a-log-integrity-and-context`)**: Completed. Closed NDJSON corruption from TypeORM `logging: true` via `TypeOrmNdjsonLogger`, added `AsyncLocalStorage` request/actor context, fixed guard/filter singleton races, switched durations to monotonic `hrtime.bigint()`, and expanded secret/PII redaction (`AD-011`). Spec: [.specs/features/m5a-log-integrity-and-context/](.specs/features/m5a-log-integrity-and-context/).
- **M5b (`m5b-container-log-pipeline`)**: Completed. Added multi-stage `Dockerfile`, Compose `api` service with `json-file` log rotation, and the optional Grafana Loki + Alloy observability profile (`AD-011`). Spec: [.specs/features/m5b-container-log-pipeline/](.specs/features/m5b-container-log-pipeline/).
- **M6 (`m6-swagger-openapi-accuracy`)**: Completed. Aligned `GET /api-json` with live behavior: declared cookie security schemes and `@ApiCookieAuth()`, corrected status codes (`200`/`401`/`403`/`422`/`429`/`503`), aligned DTO schemas/enums/bounds and descriptions with Zod and `user_role_enum`, documented headers (`Retry-After`, `x-request-id`, `x-correlation-id`), cleaned up stale DTOs, and added automated OpenAPI contract e2e tests. Spec: [.specs/features/m6-swagger-openapi-accuracy/](.specs/features/m6-swagger-openapi-accuracy/).
