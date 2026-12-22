# Roadmap

`nest-base-api` is a template. Each milestone is a shippable state of the base; a project forks from the latest one.

Milestones are built on `feature/<slug>` branches from `development` (see `AGENTS.md`). `main` moves only when a milestone is released.

| Milestone | State | Exit criteria |
| --- | --- | --- |
| **M0 — Foundation** | done | History restored, Yarn is the lockfile, `.specs/`, `AGENTS.md` and `ROADMAP.md` committed |
| **M1 — Safe to build on** | done | A non-admin cannot create, delete or promote users; a user edits only their own profile; an empty database migrates; a seeded admin can log in |
| **M2 — Hardened auth** | done | `role` is a controlled enum (`user`/`admin`), successful logins record `lastLoginAt` (`m2-enum-and-last-login`), responses are enumeration-safe (`AD-004`), OTPs expire via `OTP_TTL_MINUTES`, per-IP in-memory rate limits run globally and on auth endpoints (`AD-005`), and runtime env vars are validated at boot (`AD-009`, `m2-hardened-auth`) |
| **M3 — Scale-ready** | done | The role is read from Redis with correct invalidation and a database fallback; rate limiting moves to Redis as primary store with in-memory fallback |
| **M4 — Operations** | done | Health check, structured logs, CI |
| **M5a — Log integrity & request context** | done | `AsyncLocalStorage` + Fastify `onRequest` hook (`request_id`, `correlation_id`, `origin`, `ip`, PII-minimal `actor`), `TRUST_PROXY`/`SERVICE_NAME`/`DB_LOGGING` in `.env` (`AD-009`), singleton race fixes in `AuthGuard` and exception filters, TypeORM NDJSON logger adapter (no plain-text SQL breaking NDJSON), monotonic `duration_ms` (`hrtime.bigint`), distinct `fatal` level, `category` (`operational`/`audit`/`business`), `BigInt`-safe serialization, and expanded secret/PII redaction (`AD-011`) |
| **M5b — Container log pipeline** | done | Multi-stage `Dockerfile`, Compose `api` service with `json-file` log rotation (`max-size`/`max-file`), and optional lightweight self-hosted Grafana Loki + Alloy Compose profile collecting container NDJSON streams with differentiated retention for `audit` vs `operational` (`AD-011`) |
| **M6 — Swagger/OpenAPI accuracy** | planned | OpenAPI spec (`/api-json`) matches the live implementation: cookie security schemes declared, missing `@ApiCookieAuth()`/status codes (`200`, `401`, `403`, `422`, `429`, `503`) fixed, DTO schemas/enums/bounds aligned with Zod, accurate descriptions/examples (no stale `403`, soft-delete vs permanent delete, `422` vs `404`), headers (`Retry-After`, `x-request-id`, `x-correlation-id`) documented, unused DTOs cleaned up, and contract tests preventing drift |

## M3 trigger

Redis is introduced when either condition holds:

- the API runs more than one instance, so in-process throttling and caches diverge;
- a measurement shows the per-request role query costs more than the cache it replaces.

Until then the database is read per authenticated request.

## M4 trigger

Before the first production deployment of a project that forks this base.

## M5 trigger

- **M5a**: Immediate next milestone (closes NDJSON corruption from TypeORM `logging: true`, missing actor/request context, guard/filter singleton races, and `Date.now()` negative durations).
- **M5b**: Before running the API in containers or deploying to production.

## M6 scope & acceptance criteria (Swagger/OpenAPI)

Audit run against live `GET /api-json` (14 routes, all exist in code; zero phantom endpoints) and controllers/DTOs:

- **P1 — Auth, HTTP status codes & contract bugs**:
  - Register `.addCookieAuth('accessToken')` (and refresh cookie scheme for `/auth/refreshToken`) in `DocumentBuilder` (`main.ts`); add `@ApiCookieAuth()` on `POST /auth/deleteOTP` and `POST /auth/changePassword`.
  - Fix default `201` on `POST /auth/deleteOTP` and `POST /auth/changePassword` to `200`, and document `401`/`403`/`404`/`422` accurately per route.
  - Add `503` response schema, tag (`health`), and summaries on `GET /health` and `GET /health/ready`.
  - Document `403` on all `/user/*` endpoints, remove misplaced class-level `404`/`409`/`422` responses from routes that never emit them, and add `422` on Zod-validated `/auth/*` routes.
  - Document `429` + `Retry-After` on rate-limited routes and `x-request-id`/`x-correlation-id` headers globally.
- **P2 — DTO schemas, validation bounds & descriptions**:
  - Align `CreateUserDto` with Zod (`username` optional/nullable 3–50, `role` enum `user|admin` optional, `name` 3–100, `password` 8–24, `email` format).
  - Align `SignInAuthDto`, `ForgotPasswordAuthDto` (fix `"property to update"` wording, `value` bounds/email rule), `ChangePasswordAuthDto` (accepts current password or OTP, `newPassword` 8–24), and `PatchUserDto` (per-property rules and admin-only `role`).
  - Add explicit response DTOs for `POST /auth/whoIAm`, `POST /auth/forgotPassword`, `GET /health`, `GET /health/ready`, and align error response schemas (`ErrorCommonDto` vs `{ statusCode, message }`).
  - Fix inaccurate descriptions (`DELETE /user/:id` is soft-delete, not permanent removal; `422` in `UserController` is Zod validation, not `'User not found'`).
- **P3 — Metadata, hygiene & dead DTOs**:
  - Populate `DocumentBuilder` title/description/version/tags from `SERVICE_NAME` / `package.json`; tag `GET /`; fix typos (`'No token provide'`) and missing operation summaries; document `Set-Cookie` on `/auth/login` and empty bodies on `logout`/`refreshToken`.
  - Remove or update stale DTOs (`response-login-forbidden-auth.dto.ts`, unused `update-user.dto.ts`).
- **Correction phases**: (1) Security schemes & HTTP status codes → (2) Request/response/error DTOs & descriptions → (3) Metadata, cleanup & automated OpenAPI contract e2e test.
- **Exit criteria**: `GET /api-json` defines cookie `securitySchemes`, zero `201` drift on `200` routes, every route has tag/summary/accurate status codes and schemas, `CreateUserDto`/`UserDto` match `user_role_enum`, and an automated test validates `/api-json` invariants in CI.
