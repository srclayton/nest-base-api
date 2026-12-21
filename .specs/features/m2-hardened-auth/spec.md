# M2 — Hardened Auth Specification

**Approved**: 2026-12-21 - user: "Aprovado"

## Problem Statement

After `m2-enum-and-last-login`, the authentication endpoints still leak account existence and lack abuse protections: `POST /auth/login` returns `404` for unknown usernames, `403` for wrong passwords, and allows inactive users past the credential check; `POST /auth/forgotPassword` returns `404` when missing and `201` with internal IDs (`oneTimePasswordId`, `emailId`) when found; one-time passwords never expire; and public auth endpoints have no rate limiting. Closing these gaps completes M2 as defined in `ROADMAP.md`, `AD-004`, and `AD-005`.

## Goals

- [ ] `POST /auth/login` and `POST /auth/forgotPassword` never reveal whether an account exists, is inactive, or succeeded in sending email.
- [ ] Every OTP expires `OTP_TTL_MINUTES` (from `.env`, recommended value `15` in `.env.example`) after creation and is rejected on both login and password change after expiry.
- [ ] Endpoints enforce in-process per-IP rate limits configured via `.env` (`RATE_LIMIT_GLOBAL_MAX`/`RATE_LIMIT_GLOBAL_WINDOW_SECONDS`, `LOGIN_RATE_LIMIT_MAX`/`LOGIN_RATE_LIMIT_WINDOW_SECONDS`, `FORGOT_PASSWORD_RATE_LIMIT_MAX`/`FORGOT_PASSWORD_RATE_LIMIT_WINDOW_SECONDS`), returning `429` with `Retry-After`.
- [ ] Application boot validates all required `.env` variables and fails fast listing every missing or invalid key without exposing secret values.

## Out of Scope

| Feature | Reason |
| --- | --- |
| Redis role cache and Redis-primary rate-limit store (with in-memory fallback) | M3 — triggered by multiple instances or measured cost (`AD-005`, `AD-006`) |
| Health check, structured logging pipeline, CI | M4 — before first production deploy of a forked project |
| Password complexity policy and refresh-token rotation | Separate hardening; not part of M2 exit criteria |
| Account lockout after repeated failures | Rate limiting covers brute-force throttling in M2 without adding lockout recovery UX |
| Invalidating OTP on `POST /auth/login` | Existing flow returns `otp: true` and deletes the OTP in `POST /auth/changePassword` |
| Changing `POST /auth/changePassword` non-OTP `404`/`403` behavior | Authenticated route; only expired OTP rejection is in scope here |
| Fixing `POST /auth/forgotPassword` `property` vs `findExistingUser` contract outside generic response | Bug fix belongs only if needed for matching behavior; do not expand API contract |

---

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Scope | Single spec `m2-hardened-auth` covering enumeration-safe responses, OTP expiry, and rate limits | Closes M2 in one milestone | y |
| Login error body | `401` with `{ statusCode: 401, message: "Invalid credentials" }` for unknown user, wrong password/OTP, and `isActive: false` | Matches `AD-004` and NestJS `UnauthorizedException` JSON shape | y |
| `forgotPassword` generic response | `202` with `{ statusCode: 202, message: "If the account exists, a temporary password has been sent." }` and no `oneTimePasswordId` or `emailId` | Prevents account enumeration across missing, active, and email-failure paths (`AD-004`) | y |
| `forgotPassword` email/OTP failure | Log the error server-side and still return `202` with the same generic body | Returning `500` only when an account exists would leak existence | y |
| `forgotPassword` lookup for `property: 'email'` vs `'username'` | Look up strictly by the requested `property` and `value` | Keeps `findExistingUser` and `getUserIdAndEmail` consistent and avoids issuing OTP for mismatched fields | default |
| OTP storage for expiry | New non-null `expiresAt` timestamp column on `one_time_password` added via a TypeORM migration (`AD-003`) | Persisted in PostgreSQL so expiry survives restarts; `NULL` is avoided for newly generated OTPs | default |
| OTP TTL | `OTP_TTL_MINUTES` from `.env` (example value `15` in `.env.example`), kept active after `login` (`otp: true`) until `changePassword` deletes it (`AD-009`) | Keeps the existing `login -> changePassword` redirect flow while enforcing explicit `.env` configuration | y |
| Configuration constants | Every runtime constant comes from `.env`, is documented in `.env.example`, and fails boot validation if missing/invalid (`AD-009`); no silent hardcoded fallbacks | User explicitly requested extracting constants to `.env` and validating all `.env` variables at startup | y |
| Optional env vars & CLI vars | `EMAIL_CCO_ADDRESS` stays optional; `ADMIN_USERNAME`/`ADMIN_EMAIL`/`ADMIN_PASSWORD` stay validated only in `admin.seed.ts` | `EMAIL_CCO_ADDRESS` is already optional in `auth.controller.ts` and `ADMIN_*` are seed-CLI-only | default |
| Expired OTP response on `changePassword` | `401` with `{ statusCode: 401, message: "Invalid credentials" }` | Consistent with login failure semantics | default |
| Rate-limit store and scope | In-process memory per client IP (`AD-005`), Redis-primary + in-memory fallback deferred to M3; global (`RATE_LIMIT_GLOBAL_MAX=100`, `RATE_LIMIT_GLOBAL_WINDOW_SECONDS=60`), `login` (`LOGIN_RATE_LIMIT_MAX=5`, `LOGIN_RATE_LIMIT_WINDOW_SECONDS=60`), and `forgotPassword` (`FORGOT_PASSWORD_RATE_LIMIT_MAX=3`, `FORGOT_PASSWORD_RATE_LIMIT_WINDOW_SECONDS=60`) | Defense in depth with all thresholds tunable via `.env` (`AD-009`) and no new infrastructure in M2 | y |
| Rate-limit exceeded response | HTTP `429` with `Retry-After` header (integer seconds remaining in window) | Standard HTTP contract for throttled clients | y |
| Existing `test/auth.e2e-spec.ts` expectation | Update the failed-login test assertion from `403` to `401` and assert `message: "Invalid credentials"` | Required by `AD-004` | default |

**Open questions:** none - all resolved or logged above.

---

## User Stories

### P1: Enumeration-safe auth responses ⭐ MVP

**User Story**: As the operator of a forked project, I want `login` and `forgotPassword` to return indistinguishable responses regardless of account existence or status, so that attackers cannot enumerate valid usernames or emails.

**Why P1**: Directly enforces `AD-004` and closes an active information-disclosure issue in the template.

**Acceptance Criteria**:

1. IF a client calls `POST /auth/login` with a username that does not exist THEN the system SHALL return `401` with `{ "statusCode": 401, "message": "Invalid credentials" }`. <!-- unwanted-behavior -->
2. IF a client calls `POST /auth/login` with an existing active username and an invalid password and no valid active OTP THEN the system SHALL return `401` with `{ "statusCode": 401, "message": "Invalid credentials" }`. <!-- unwanted-behavior -->
3. IF a client calls `POST /auth/login` with an inactive user (`isActive: false`) THEN the system SHALL return `401` with `{ "statusCode": 401, "message": "Invalid credentials" }` and leave `lastLoginAt` unchanged. <!-- unwanted-behavior -->
4. WHEN a client calls `POST /auth/forgotPassword` with a valid payload for an existing active account THEN the system SHALL return `202` with `{ "statusCode": 202, "message": "If the account exists, a temporary password has been sent." }` without `oneTimePasswordId` or `emailId`. <!-- event-driven -->
5. IF a client calls `POST /auth/forgotPassword` with a valid payload for a nonexistent account THEN the system SHALL return `202` with `{ "statusCode": 202, "message": "If the account exists, a temporary password has been sent." }` without creating an OTP or sending an email. <!-- unwanted-behavior -->
6. IF sending the OTP email fails for an existing account during `POST /auth/forgotPassword` THEN the system SHALL log the failure server-side and return `202` with `{ "statusCode": 202, "message": "If the account exists, a temporary password has been sent." }`. <!-- unwanted-behavior -->

**Independent Test**: Call `POST /auth/login` for an unknown user, a wrong password, and an inactive user expecting identical `401` bodies; call `POST /auth/forgotPassword` for a missing user, an existing user, and a failing mailer expecting identical `202` bodies with no IDs.

---

### P1: OTP expiry ⭐ MVP

**User Story**: As the operator of a forked project, I want one-time passwords to expire 15 minutes after creation, so that leaked or forgotten temporary passwords cannot be used indefinitely.

**Why P1**: Directly closes the OTP expiry requirement in M2 without changing the `login -> changePassword` flow.

**Acceptance Criteria**:

1. WHEN `POST /auth/forgotPassword` creates an OTP for an existing active user THEN the system SHALL persist `expiresAt` set to `OTP_TTL_MINUTES` (from `.env`) minutes after creation time. <!-- event-driven -->
2. WHEN the migrations run on an empty database THEN the system SHALL create the `one_time_password.expiresAt` timestamp column. <!-- event-driven -->
3. IF a client calls `POST /auth/login` using an active OTP whose `expiresAt` is in the past THEN the system SHALL return `401` with `{ "statusCode": 401, "message": "Invalid credentials" }`. <!-- unwanted-behavior -->
4. IF an authenticated user calls `POST /auth/changePassword` using an active OTP whose `expiresAt` is in the past THEN the system SHALL return `401` with `{ "statusCode": 401, "message": "Invalid credentials" }` and leave the user's password unchanged. <!-- unwanted-behavior -->
5. WHEN a client logs in with a non-expired active OTP THEN the system SHALL return `200` with `{ "statusCode": 200, "otp": true }` and keep the OTP active until `POST /auth/changePassword` deletes it. <!-- event-driven -->

**Independent Test**: Create an OTP via `forgotPassword` and verify `expiresAt` is ~15 minutes ahead; backdate `expiresAt` to the past and verify both `POST /auth/login` and `POST /auth/changePassword` reject it with `401`; with a non-expired OTP verify `login` returns `200` with `otp: true` and `changePassword` succeeds and deactivates the OTP.

---

### P1: In-memory per-IP rate limiting ⭐ MVP

**User Story**: As the operator of a forked project, I want global, `login`, and `forgotPassword` endpoints rate-limited per IP in process memory using `.env` configuration, so that brute-force, email-flooding, and general scraping attempts are throttled on a single instance.

**Why P1**: Directly closes the rate-limit requirement in M2 under `AD-005`.

**Acceptance Criteria**:

1. IF the same client IP exceeds `LOGIN_RATE_LIMIT_MAX` `POST /auth/login` requests within `LOGIN_RATE_LIMIT_WINDOW_SECONDS` seconds THEN the system SHALL return `429` with a `Retry-After` header. <!-- unwanted-behavior -->
2. IF the same client IP exceeds `FORGOT_PASSWORD_RATE_LIMIT_MAX` `POST /auth/forgotPassword` requests within `FORGOT_PASSWORD_RATE_LIMIT_WINDOW_SECONDS` seconds THEN the system SHALL return `429` with a `Retry-After` header. <!-- unwanted-behavior -->
3. WHILE one client IP is rate-limited on any throttled route, the system SHALL continue accepting requests within limits from a different client IP. <!-- state-driven -->
4. WHILE `POST /auth/login` is within `LOGIN_RATE_LIMIT_MAX` requests per `LOGIN_RATE_LIMIT_WINDOW_SECONDS` seconds for a client IP, the system SHALL process the request normally without returning `429`. <!-- state-driven -->
5. IF the same client IP exceeds `RATE_LIMIT_GLOBAL_MAX` requests within `RATE_LIMIT_GLOBAL_WINDOW_SECONDS` seconds on a non-auth route THEN the system SHALL return `429` with a `Retry-After` header. <!-- unwanted-behavior -->

**Independent Test**: Send `LOGIN_RATE_LIMIT_MAX` login requests from one IP expecting no `429`, then one more expecting `429` with `Retry-After`; repeat for `forgotPassword` and a general route (configured with a low test env override or sending `max + 1`); verify a distinct IP is unaffected.

---

### P1: Startup environment validation ⭐ MVP

**User Story**: As the operator of a forked project, I want the API to validate every required environment variable at startup, so that missing or malformed configuration fails immediately instead of breaking later at runtime.

**Why P1**: Enforces `AD-009` and prevents silent misconfiguration when `OTP_TTL_MINUTES` and rate-limit settings live exclusively in `.env`.

**Acceptance Criteria**:

1. IF any required runtime environment variable (`DB_TYPE`, `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_DATABASE`, `PORT`, `API_CORS_ORIGIN`, `EMAIL_FROM_NAME`, `EMAIL_FROM_ADDRESS`, `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_SECURE`, `EMAIL_USER`, `EMAIL_PASS`, `JWT_PUBLIC_ACCESS_TOKEN`, `JWT_PRIVATE_ACCESS_TOKEN`, `JWT_PUBLIC_REFRESH_TOKEN`, `JWT_PRIVATE_REFRESH_TOKEN`, `OTP_TTL_MINUTES`, `RATE_LIMIT_GLOBAL_MAX`, `RATE_LIMIT_GLOBAL_WINDOW_SECONDS`, `LOGIN_RATE_LIMIT_MAX`, `LOGIN_RATE_LIMIT_WINDOW_SECONDS`, `FORGOT_PASSWORD_RATE_LIMIT_MAX`, `FORGOT_PASSWORD_RATE_LIMIT_WINDOW_SECONDS`) is missing or empty at boot THEN the system SHALL abort startup and throw an error listing every missing variable key without printing variable values. <!-- unwanted-behavior -->
2. IF any numeric environment variable (`DB_PORT`, `PORT`, `EMAIL_PORT`, `OTP_TTL_MINUTES`, `RATE_LIMIT_GLOBAL_MAX`, `RATE_LIMIT_GLOBAL_WINDOW_SECONDS`, `LOGIN_RATE_LIMIT_MAX`, `LOGIN_RATE_LIMIT_WINDOW_SECONDS`, `FORGOT_PASSWORD_RATE_LIMIT_MAX`, `FORGOT_PASSWORD_RATE_LIMIT_WINDOW_SECONDS`) is not a positive integer (`>= 1`) THEN the system SHALL abort startup and throw an error naming the invalid variable key. <!-- unwanted-behavior -->
3. WHEN all required runtime environment variables are present and valid at boot THEN the system SHALL initialize the application and expose those parsed values through configuration. <!-- event-driven -->

**Independent Test**: Run the config validator (and boot test) with missing keys, empty string values, and non-positive numeric values asserting it throws listing the offending keys and never echoes secret values; then run with a complete valid env asserting parsed numeric values are returned.

---

## Edge Cases

- IF `POST /auth/forgotPassword` is called for an inactive user (`isActive: false`) THEN the system SHALL return `202` with the generic message without creating an OTP or sending an email.
- IF `POST /auth/login` receives a `username` or `password` failing Zod validation THEN the system SHALL continue returning `422` validation error (schema validation runs before credential lookup).
- IF `POST /auth/forgotPassword` receives an invalid payload (e.g., invalid email format) THEN the system SHALL continue returning `422` validation error.
- WHEN `POST /auth/forgotPassword` is called again for an existing active user who already has an OTP THEN the system SHALL deactivate the previous OTP and create a new OTP with a fresh `OTP_TTL_MINUTES` `expiresAt`.
- IF an OTP row has `expiresAt` equal to `now` or earlier (`expiresAt <= now`) THEN the system SHALL treat it as expired.

---

## Implicit-Requirement Dimensions Sweep

| Dimension | Resolution |
| --- | --- |
| Input validation & bounds | Existing Zod schemas on `login` and `forgotPassword` remain (`422`); runtime env vars validated at boot with Zod (`BASE-41`–`BASE-43`). |
| Failure / partial-failure states | Email/OTP send failures in `forgotPassword` are logged and return generic `202` (`BASE-30`). |
| Idempotency / retry / duplicate handling | Re-requesting `forgotPassword` replaces the prior active OTP with a fresh 15-minute `expiresAt` (Edge Case). |
| Auth boundaries & rate limits | Inactive users rejected with `401` on `login` (`BASE-27`); per-IP in-memory limits configured via `.env`: global `100`/`60s`, `login` `5`/`60s`, `forgotPassword` `3`/`60s` (`BASE-36`–`BASE-40`). |
| Concurrency / ordering | N/A because single-instance template (`AD-005`) and OTP replacement deactivates all prior active rows for the user. |
| Data lifecycle / expiry | `one_time_password.expiresAt` set to +15 min on creation; expired rows rejected on both `login` and `changePassword` (`BASE-31`–`BASE-35`). |
| Observability | Email delivery failures in `forgotPassword` are logged server-side (`BASE-30`); structured log pipeline stays in M4. |
| External-dependency failure | Mailer failure in `forgotPassword` never bubbles as `500` or leaks account existence (`BASE-30`). |
| State-transition integrity | Valid OTP stays active through `login` (`otp: true`) and is deactivated by `changePassword` (`BASE-35`); inactive users cannot transition into a session (`BASE-27`). |

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| BASE-25 | P1: Enumeration-safe auth responses ⭐ MVP | Implemented | T5 |
| BASE-26 | P1: Enumeration-safe auth responses ⭐ MVP | Implemented | T5 |
| BASE-27 | P1: Enumeration-safe auth responses ⭐ MVP | Implemented | T5 |
| BASE-28 | P1: Enumeration-safe auth responses ⭐ MVP | Implemented | T5 |
| BASE-29 | P1: Enumeration-safe auth responses ⭐ MVP | Implemented | T5 |
| BASE-30 | P1: Enumeration-safe auth responses ⭐ MVP | Implemented | T5 |
| BASE-31 | P1: OTP expiry ⭐ MVP | Implemented | T4, T5 |
| BASE-32 | P1: OTP expiry ⭐ MVP | Implemented | T3 |
| BASE-33 | P1: OTP expiry ⭐ MVP | Implemented | T4, T5 |
| BASE-34 | P1: OTP expiry ⭐ MVP | Implemented | T4, T5 |
| BASE-35 | P1: OTP expiry ⭐ MVP | Implemented | T4, T5 |
| BASE-36 | P1: In-memory per-IP rate limiting ⭐ MVP | Implemented | T6, T7 |
| BASE-37 | P1: In-memory per-IP rate limiting ⭐ MVP | Implemented | T6, T7 |
| BASE-38 | P1: In-memory per-IP rate limiting ⭐ MVP | Implemented | T6, T7 |
| BASE-39 | P1: In-memory per-IP rate limiting ⭐ MVP | Implemented | T6, T7 |
| BASE-40 | P1: In-memory per-IP rate limiting ⭐ MVP | Implemented | T6, T7 |
| BASE-41 | P1: Startup environment validation ⭐ MVP | Implemented | T1, T2 |
| BASE-42 | P1: Startup environment validation ⭐ MVP | Implemented | T1 |
| BASE-43 | P1: Startup environment validation ⭐ MVP | Implemented | T1, T2 |

**ID format:** `BASE-[NUMBER]`

**Status values:** Pending → In Design → In Tasks → Implementing → Verified

**Coverage:** 19 total, 19 mapped to tasks, 0 unmapped (all implemented and verified)

---

## Sources

- `ROADMAP.md` — M2 exit criteria (OTP expiry, rate limits, enumeration-safe responses).
- `.specs/STATE.md` — `AD-003` (migrations only), `AD-004` (enumeration-safe responses), `AD-005` (in-memory rate limiting), `AD-007` (e2e against PostgreSQL), `AD-009` (constants from `.env`).
- `.specs/features/m2-hardened-auth/context.md` — user decisions from gray-area discussion (2026-12-21).

---

## Success Criteria

- [ ] `POST /auth/login` returns `401` `{ statusCode: 401, message: "Invalid credentials" }` for unknown user, wrong password/OTP, and inactive user.
- [ ] `POST /auth/forgotPassword` returns `202` with the generic message and no IDs for existing, missing, inactive, and email-failure cases.
- [ ] `one_time_password.expiresAt` is created by migration, populated to `createdAt + OTP_TTL_MINUTES` (from `.env`), and enforced on both `login` and `changePassword`.
- [ ] Global (`RATE_LIMIT_GLOBAL_MAX`/`RATE_LIMIT_GLOBAL_WINDOW_SECONDS`), `POST /auth/login` (`LOGIN_RATE_LIMIT_MAX`/`LOGIN_RATE_LIMIT_WINDOW_SECONDS`), and `POST /auth/forgotPassword` (`FORGOT_PASSWORD_RATE_LIMIT_MAX`/`FORGOT_PASSWORD_RATE_LIMIT_WINDOW_SECONDS`) enforce per-IP in-memory limits from `.env` and return `429` with `Retry-After` when exceeded, without blocking other IPs.
- [ ] Startup config validation fails fast listing all missing/invalid env keys (never echoing values) and boots cleanly when all required variables are valid.
