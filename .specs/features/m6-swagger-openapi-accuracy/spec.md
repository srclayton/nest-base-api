# M6 — Swagger/OpenAPI Accuracy Specification

**Status**: Approved
**Approved**: 2026-12-22 - user: "Aprovado, assim que finalizar design e taks pode iniciar o desenvolvimento com a regra anterior (inclusive se quiser manter isso memoria). Vc é o orquestrador e utiliza os subagents para desenvolver"

## Problem Statement

An audit of the live OpenAPI specification served at `GET /api-json` (14 routes, 11 schemas) against the actual controllers, guards, DTOs, and Zod schemas revealed 20 concrete discrepancies: missing cookie `securitySchemes`, missing `@ApiCookieAuth()` on protected auth routes, wrong `201` defaults on `200` routes, missing `403`/`422`/`429`/`503` responses, omitted correlation/retry headers, DTO constraints and enums that contradict Zod (`username`, `role: 'Admin|User'`), inaccurate descriptions (`soft-delete` described as permanent removal, `422` described as `'User not found'`), stale/dead DTOs, and `401`/`429` runtime error bodies missing the `error` field declared by `ErrorCommonDto`. Consumers and forked projects need `/api-json` to accurately reflect the real API contract, protected by an automated contract test in CI.

## Goals

- [ ] `GET /api-json` accurately reflects authentication schemes, HTTP status codes, headers, request/response schemas, validation bounds, enums, and descriptions across all 14 existing routes.
- [ ] All runtime `401` and `429` error bodies match `ErrorCommonDto` (`{ statusCode, error, message }`).
- [ ] Dead DTOs (`response-login-forbidden-auth.dto.ts`, `update-user.dto.ts`) are removed and an automated e2e contract test guards `/api-json` against drift.

## Out of Scope

| Feature | Reason |
| --- | --- |
| Adding new endpoints or pagination/filtering | No list route exists today; M6 aligns documentation with the current 14 routes |
| Changing auth, RBAC, OTP, or rate-limit business logic | Only `error` field addition on `401`/`429` bodies is in scope |
| Removing `UserService.findAll()` | Unrelated dead method not tied to `UpdateUserDto` |
| Introducing `nestjs-zod` or other new npm dependencies | Keep existing `@nestjs/swagger` decorators and zero new dependencies |
| Changing `ResponseLoginAuthDto`, `ResponseCreateUserDto`, `ResponseGetByIdUserDto`, or `ResponseUserDto` runtime shapes | Existing success contracts stay unchanged |

---

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Error payload shape on `401` / `429` | Add `error: 'Unauthorized'` to `INVALID_CREDENTIALS_BODY` (`401`) and `error: 'Too Many Requests'` to `RateLimitGuard` (`429`) so all errors match `ErrorCommonDto` | User explicitly chose runtime standardization | y |
| Existing e2e tests asserting `401` / `429` bodies | Update assertions in `test/auth.e2e-spec.ts` and `test/rate-limit.e2e-spec.ts` (and unit tests if matching exact object) to include `error` | Required consequence of standardizing runtime `401`/`429` payloads | y |
| Dead DTO cleanup | Delete `src/auth/dto/response-login-forbidden-auth.dto.ts` and `src/user/dto/update-user.dto.ts` (plus its dead `update()` stub & import in `src/user/user.service.ts`) | `UpdateUserDto` is referenced only by `UserService.update()`; removing that stub keeps compilation clean without affecting any route | y |
| Swagger metadata & helper | Extract `buildSwaggerDocument(app, configService)` used by `src/main.ts` and `test/openapi.e2e-spec.ts`; `title = SERVICE_NAME`, `version = package.json version` | User chose shared helper so contract tests run against the exact document served in production | y |
| Cookie security scheme names | `accessToken` (`addCookieAuth('accessToken', ..., 'accessToken')`) for cookie-auth routes and `refreshToken` for `POST /auth/refreshToken` | Matches the actual httpOnly cookie names set in `AuthService.setTokensInCookie` | default |
| Typo and wording fixes | Fix `'No token provide'` → `'No token provided'`; fix `DELETE /user/:id` to describe soft-delete; fix `422` description to Zod validation error; fix `ResponseUserDto` example | Matches actual runtime behavior | default |

**Open questions:** none - all resolved or logged above.

---

## User Stories

### P1: Security schemes, HTTP status codes, and headers ⭐ MVP

**User Story**: As an API consumer, I want accurate cookie auth schemes, HTTP status codes, and headers in `/api-json`, so that generated clients and manual calls match the real server contract.

**Why P1**: Missing `securitySchemes`, wrong `201` codes, and missing `403`/`422`/`429`/`503` responses mislead consumers directly.

**Acceptance Criteria**:

1. The OpenAPI document returned by `GET /api-json` SHALL define cookie `securitySchemes` for `accessToken` (in `cookie`, name `accessToken`) and `refreshToken` (in `cookie`, name `refreshToken`). <!-- ubiquitous -->
2. WHEN a route uses `AuthGuard` (`logout`, `whoIAm`, `deleteOTP`, `changePassword`, `POST /user`, `GET /user/:id`, `PATCH /user/:id`, `DELETE /user/:id`) THEN the OpenAPI operation SHALL require the `accessToken` cookie security scheme, and `POST /auth/refreshToken` SHALL require the `refreshToken` cookie security scheme. <!-- event-driven -->
3. The OpenAPI document SHALL declare HTTP `200` (not `201`) for `POST /auth/deleteOTP` and `POST /auth/changePassword`, matching their runtime `HttpStatus.OK` responses. <!-- ubiquitous -->
4. The OpenAPI document SHALL declare HTTP `503` with a readiness error schema on `GET /health/ready`, and assign tag `health` and summaries to both `GET /health` and `GET /health/ready`. <!-- ubiquitous -->
5. The OpenAPI document SHALL declare HTTP `403` on all `/user/*` routes, omit misplaced `404` on `POST /user` and misplaced `409` on `GET /user/:id`, and declare HTTP `422` on Zod-validated routes (`POST /auth/login`, `POST /auth/forgotPassword`, `POST /auth/changePassword`, `POST /user`, `GET /user/:id`, `PATCH /user/:id`, `DELETE /user/:id`). <!-- ubiquitous -->
6. The OpenAPI document SHALL declare HTTP `429` with the `Retry-After` response header on all rate-limited routes (every route except `/health` and `/health/ready`) and document `x-request-id` and `x-correlation-id` response headers globally (plus optional request headers). <!-- ubiquitous -->

**Independent Test**: Boot the test app, call `GET /api-json`, and inspect `components.securitySchemes`, every path's `security`, `responses`, and response headers.

---

### P1: Uniform runtime error payloads (`ErrorCommonDto`) ⭐ MVP

**User Story**: As an API consumer, I want `401` and `429` error responses to follow `ErrorCommonDto` (`{ statusCode, error, message }`), so that error parsing works uniformly across every endpoint.

**Why P1**: Chosen explicitly during spec discussion so Swagger's `ErrorCommonDto` matches runtime responses 100%.

**Acceptance Criteria**:

1. IF `POST /auth/login` rejects credentials (unknown user, wrong password/OTP, inactive user, expired OTP) OR `POST /auth/changePassword` rejects an expired OTP THEN the system SHALL return `401` with `{ "statusCode": 401, "error": "Unauthorized", "message": "Invalid credentials" }`. <!-- unwanted-behavior -->
2. IF `RateLimitGuard` rejects a request on any rate-limited route THEN the system SHALL return `429` with `{ "statusCode": 429, "error": "Too Many Requests", "message": "Too many requests" }` and the `Retry-After` header. <!-- unwanted-behavior -->

**Independent Test**: Trigger invalid login (`401`), expired OTP on `changePassword` (`401`), and rate limit exceeded (`429`) in e2e tests and assert exact `{ statusCode, error, message }` equality.

---

### P2: Accurate DTO schemas, bounds, and descriptions

**User Story**: As a developer consuming or forking the template, I want DTO schemas, validation bounds, enums, examples, and descriptions in Swagger to match the actual Zod rules and responses.

**Why P2**: Eliminates misleading examples (`Admin|User`, permanent delete, `'User not found'` for `422`) and undocumented response bodies.

**Acceptance Criteria**:

1. The OpenAPI `CreateUserDto` schema SHALL mark `username` as optional and nullable (`minLength: 3`, `maxLength: 50`), mark `role` as optional enum `['user', 'admin']` (default `'user'`, not `'Admin|User'`), mark `name` with `minLength: 3, maxLength: 100`, `password` with `minLength: 8, maxLength: 24`, and `email` with `format: 'email'`. <!-- ubiquitous -->
2. The OpenAPI `UserDto` schema SHALL declare `role` as enum `['user', 'admin']`. <!-- ubiquitous -->
3. The OpenAPI `SignInAuthDto`, `ForgotPasswordAuthDto`, `ChangePasswordAuthDto`, and `PatchUserDto` schemas SHALL reflect actual Zod constraints (`SignInAuthDto`: `username` 4–50, `password` 1–24; `ForgotPasswordAuthDto`: accurate lookup description, `value` 4–50 and email format note when `property` is `'email'`; `ChangePasswordAuthDto`: `password` accepts current password or OTP 8–24, `newPassword` 8–24; `PatchUserDto`: per-property rules and admin-only `role` enum `'user'|'admin'`). <!-- ubiquitous -->
4. The OpenAPI document SHALL attach explicit response schemas for `POST /auth/whoIAm`, `POST /auth/forgotPassword`, `POST /auth/deleteOTP`, `POST /auth/changePassword`, `GET /health`, and `GET /health/ready`, document `Set-Cookie` headers on `POST /auth/login` (and empty `200` bodies on `logout`/`refreshToken`), and use `ErrorCommonDto` on documented error responses. <!-- ubiquitous -->
5. The OpenAPI document SHALL accurately describe `DELETE /user/:id` as a soft-delete (`isActive: false`), describe `422` responses as Zod validation errors (not `'User not found'`), and fix the `'No token provide'` typo to `'No token provided'`. <!-- ubiquitous -->

**Independent Test**: Inspect `components.schemas` and operation descriptions/responses in `GET /api-json` against every Zod rule in the controllers/services.

---

### P3: Metadata, dead DTO cleanup, and OpenAPI contract test

**User Story**: As a maintainer of the base template, I want clean OpenAPI metadata, no unused legacy DTOs, and an automated e2e contract test in CI so documentation never drifts silently again.

**Why P3**: Locks accuracy permanently for this template and every project forked from it.

**Acceptance Criteria**:

1. The OpenAPI document built by `buildSwaggerDocument(app, configService)` SHALL set `info.title` to `SERVICE_NAME` and `info.version` to `package.json`'s `version`, and every route (including `GET /`) SHALL have at least one tag and a non-empty `summary`. <!-- ubiquitous -->
2. The repository SHALL remove `src/auth/dto/response-login-forbidden-auth.dto.ts` and `src/user/dto/update-user.dto.ts` (along with the dead `update()` stub and import in `src/user/user.service.ts`), leaving zero references to either file in `src/` or `test/`. <!-- ubiquitous -->
3. WHEN `yarn test:e2e` runs THEN `test/openapi.e2e-spec.ts` SHALL assert `/api-json` invariants (cookie security schemes, exact `200`/`401`/`403`/`422`/`429`/`503` status codes, `Retry-After` and correlation headers, `CreateUserDto`/`UserDto` enums and optionality, metadata, tags, and summaries on all 14 routes). <!-- event-driven -->

**Independent Test**: Run `yarn test:e2e` (specifically `test/openapi.e2e-spec.ts`), `yarn build`, and grep for removed DTO names.

---

## Edge Cases

- `POST /auth/deleteOTP` and `POST /auth/changePassword` both return HTTP `200` at runtime; OpenAPI MUST NOT retain NestJS's default `201` entry alongside `200` (`@HttpCode(HttpStatus.OK)` ensures both runtime and OpenAPI agree).
- `GET /health` and `GET /health/ready` carry `@SkipRateLimit()`, so OpenAPI MUST NOT list `429` or `Retry-After` on those two routes.
- `GET /` (root hello route) IS covered by the global `RateLimitGuard`, so OpenAPI MUST list `429` + `Retry-After` on `GET /`.
- `POST /auth/login` and `POST /auth/forgotPassword` are public, so OpenAPI MUST NOT mark them with `security`.
- `PATCH /user/:id` returns `409` only when violating unique email? Wait — `TypeOrmExceptionsFilter` maps `23505` to `409` on `PATCH /user/:id` as well as `POST /user` and `DELETE /user/:id` (already inactive), so `409` stays documented on `POST /user`, `PATCH /user/:id`, and `DELETE /user/:id`, and is omitted only from `GET /user/:id`.
- `POST /auth/changePassword` returns `404` when user is missing or password is wrong with no active OTP, `401` when active OTP is expired, and `403` when active non-expired OTP does not match — all three MUST be documented accurately.

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| SWAG-01 | P1: Security schemes, HTTP status codes, and headers ⭐ MVP | Tasks | Implementing |
| SWAG-02 | P1: Security schemes, HTTP status codes, and headers ⭐ MVP | Tasks | Implementing |
| SWAG-03 | P1: Security schemes, HTTP status codes, and headers ⭐ MVP | Tasks | Implementing |
| SWAG-04 | P1: Security schemes, HTTP status codes, and headers ⭐ MVP | Tasks | Implementing |
| SWAG-05 | P1: Security schemes, HTTP status codes, and headers ⭐ MVP | Tasks | Implementing |
| SWAG-06 | P1: Security schemes, HTTP status codes, and headers ⭐ MVP | Tasks | Implementing |
| SWAG-07 | P1: Uniform runtime error payloads (`ErrorCommonDto`) ⭐ MVP | Tasks | Implementing |
| SWAG-08 | P1: Uniform runtime error payloads (`ErrorCommonDto`) ⭐ MVP | Tasks | Implementing |
| SWAG-09 | P2: Accurate DTO schemas, bounds, and descriptions | Tasks | Implementing |
| SWAG-10 | P2: Accurate DTO schemas, bounds, and descriptions | Tasks | Implementing |
| SWAG-11 | P2: Accurate DTO schemas, bounds, and descriptions | Tasks | Implementing |
| SWAG-12 | P2: Accurate DTO schemas, bounds, and descriptions | Tasks | Implementing |
| SWAG-13 | P2: Accurate DTO schemas, bounds, and descriptions | Tasks | Implementing |
| SWAG-14 | P3: Metadata, dead DTO cleanup, and OpenAPI contract test | Tasks | Implementing |
| SWAG-15 | P3: Metadata, dead DTO cleanup, and OpenAPI contract test | Tasks | Implementing |
| SWAG-16 | P3: Metadata, dead DTO cleanup, and OpenAPI contract test | Tasks | Implementing |

**ID format:** `SWAG-[NUMBER]`

**Status values:** Pending → In Design → In Tasks → Implementing → Verified

**Coverage:** 16 total, 16 mapped to tasks, 0 unmapped

---

## Sources

- Live OpenAPI audit of `GET http://127.0.0.1:3000/api-json` (2026-12-22).
- `ROADMAP.md` — **M6 — Swagger/OpenAPI accuracy**.
- `.specs/features/m6-swagger-openapi-accuracy/context.md` — user decisions (2026-12-22).
- `.specs/STATE.md` — `AD-004`, `AD-009`, `AD-011`.

---

## Success Criteria

- [ ] `GET /api-json` declares `accessToken` and `refreshToken` cookie security schemes, accurate HTTP codes (`200` on `deleteOTP`/`changePassword`, `403` on `/user/*`, `422` on Zod routes, `429` on rate-limited routes, `503` on `/health/ready`), `Retry-After`/`x-request-id`/`x-correlation-id` headers, and aligned DTO schemas/descriptions across all 14 routes.
- [ ] All runtime `401` and `429` bodies return `{ statusCode, error, message }` matching `ErrorCommonDto`.
- [ ] `response-login-forbidden-auth.dto.ts` and `update-user.dto.ts` (plus its dead stub) are deleted with zero dangling references.
- [ ] `test/openapi.e2e-spec.ts` passes in `yarn test:e2e`, guarding `/api-json` against future drift.
