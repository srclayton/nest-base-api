# M1 — Safe to Build On Specification

**Approved**: 2026-12-07 - user: "Aprovar spec de M1"

## Problem Statement

`nest-base-api` is forked by projects, but today it is unsafe to build on. Any authenticated user can create users, edit any user and promote themselves to admin (`user.controller.ts:165` passes the body straight to `user.service.ts:60`), so the `role` column protects nothing. The schema is created by `synchronize: true` (`app.module.ts:39`), so there is no migration history and no safe path to a shared database. And there is no way to create the first admin: user creation is guarded, and there is no registration. A project that forks this base inherits all three on day one.

## Goals

- [ ] A non-admin cannot create a user, delete a user, or change any role; a non-admin edits and reads only their own profile, proved by e2e.
- [ ] Every schema change is a migration; the application runs with `synchronize: false`.
- [ ] The first admin is provisioned by an idempotent command, so a fresh deployment is usable.

## Out of Scope

| Feature | Reason |
| --- | --- |
| OTP expiry, rate limiting, enumeration-safe auth responses | M2 — separate milestone |
| Redis role cache, distributed throttling | M3 — triggered only by multiple instances or a measured cost |
| Multi-tenancy | No second tenant exists |
| Domain endpoints (quote, catalog, recipe) | This repository is the base API only |
| Public registration | AD-002: an admin provisions users |
| Password policy, refresh-token rotation | Not requested; separate hardening |
| Health check, structured logs, CI | M4 |
| README | Later; `.gitignore` no longer hides it |

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Role values | `user` and `admin`; column widened to `varchar(20)` | The existing Zod enum has exactly these two; 20 characters leaves room for a future role without a second migration | y |
| `whoIAm` response shape | `{ statusCode: 200, message: { id, role } }` | The client needs the role; the old shape returned only the id | default |
| Reading another user | self or admin only | Least privilege, consistent with AD-002; a user has no reason to read another's email | default |
| Existing development databases | dropped before the first migration (`docker compose down -v`) | An initial migration cannot run over tables created by `synchronize` | default |
| Migrations at deploy | explicit `yarn migration:run`, never on boot | Avoids a race between instances and makes the step visible | default |
| Admin seed | `yarn seed:admin` reading `ADMIN_USERNAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | No public registration; a fresh instance needs exactly one admin | y |
| Password hashing | bcrypt cost 10 | Matches the existing `hashPassword` | default |
| Test database | a dedicated `esquadri_test` database created by the docker-compose init script | Keeps the e2e suite off development data | default |
| `.specs/` tracking | committed in this repository | The spec travels with the code it describes | default |

**Open questions:** none - all resolved or logged above.

## User Stories

### P1: Authorization follows the admin model ⭐ MVP

**User Story**: As the operator of a forked project, I want the role column to actually govern user management, so that a normal account cannot escalate itself or damage other accounts.

**Why P1**: The current code lets any authenticated user promote themselves and delete others. Nothing else in the base matters until this is closed.

**Acceptance Criteria**:

1. WHEN an admin sends `POST /user` with valid data THEN the system SHALL create the user and return 201.
2. IF an authenticated non-admin sends `POST /user` THEN the system SHALL return 403 and create no user.
3. WHEN an admin sends `PATCH /user/:id` with `property` equal to `role` and `value` equal to `user` or `admin` THEN the system SHALL persist the role and return 200.
4. IF an authenticated non-admin sends `PATCH /user/:id` with `property` equal to `role` THEN the system SHALL return 403 and leave the role unchanged.
5. WHEN an authenticated user sends `PATCH /user/:id` with `property` equal to `name` or `email` and `id` equal to their own THEN the system SHALL persist the value and return 200.
6. IF an authenticated user sends `PATCH /user/:id` with `property` equal to `name` or `email` for an id other than their own THEN the system SHALL return 403.
7. WHEN an admin sends `DELETE /user/:id` THEN the system SHALL set `isActive` to false and `deletedAt` to the current time, and return 200.
8. IF an authenticated non-admin sends `DELETE /user/:id` THEN the system SHALL return 403 and leave the user active.
9. WHEN an authenticated user sends `GET /user/:id` for their own id THEN the system SHALL return 200 with their profile.
10. IF an authenticated non-admin sends `GET /user/:id` for another id THEN the system SHALL return 403.
11. IF the authenticated user's `isActive` is false THEN the system SHALL return 401 for every guarded endpoint.
12. IF a request carries a valid token whose user no longer exists THEN the system SHALL return 401 for every guarded endpoint.
13. WHEN an authenticated user sends `POST /auth/whoIAm` THEN the system SHALL return 200 with `message` equal to `{ id, role }`.

**Independent Test**: Seed an admin and a normal user, log in as each, and replay the create, patch, delete and read calls in the criteria; every non-admin call returns 403 and changes nothing.

---

### P1: Schema is controlled by migrations

**User Story**: As the operator of a forked project, I want the database schema to come from replayable migrations, so that a fresh environment and an existing one end up identical without `synchronize` guessing.

**Why P1**: `synchronize: true` rewrites the schema at boot and keeps no history. Every project that forked this base would inherit an unreplayable schema.

**Acceptance Criteria**:

1. The application SHALL connect with `synchronize` set to false in every environment.
2. WHEN `yarn migration:run` runs on an empty PostgreSQL database THEN the system SHALL create the `user` and `one_time_password` tables with every column their entities define.
3. The `user.role` column SHALL accept values of up to 20 characters.
4. WHEN `yarn migration:run` runs a second time THEN the system SHALL apply no migration and exit with status 0.

**Independent Test**: Drop the database, run the migrations, inspect the tables, then run the migrations again and confirm the exit code and the untouched schema.

---

### P2: The first admin is provisioned by a command

**User Story**: As the operator of a forked project, I want a command that creates the first admin from environment variables, so that a fresh deployment can be administered without a public registration endpoint.

**Why P2**: Authorization is not usable until one admin exists; the base must not depend on a manual SQL insert.

**Acceptance Criteria**:

1. WHEN `yarn seed:admin` runs with the three `ADMIN_*` variables set and no admin exists THEN the system SHALL create one active user with `role` equal to `admin` and a bcrypt-hashed password.
2. WHEN `yarn seed:admin` runs again THEN the system SHALL leave the existing admin unchanged and exit with status 0.
3. IF any of `ADMIN_USERNAME`, `ADMIN_EMAIL` or `ADMIN_PASSWORD` is missing THEN the system SHALL exit with a non-zero status and create no user.

**Independent Test**: Run the seed against a clean database, verify the admin can log in, run it again, and confirm there is still exactly one admin.

---

## Edge Cases

- IF a non-admin sends `PATCH /user/:id` with an unknown `property` THEN the system SHALL return 422 and change nothing.
- IF an admin sends `PATCH /user/:id` for a nonexistent id THEN the system SHALL return 404.
- IF `POST /user` is sent with an email that already exists THEN the system SHALL return 409 and create no user.
- WHEN an admin changes their own role to `user` THEN the system SHALL persist it and the next request SHALL be authorized as a non-admin.

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| BASE-01 | P1: Authorization follows the admin model | Design | Pending |
| BASE-02 | P1: Authorization follows the admin model | Design | Implementing |
| BASE-03 | P1: Authorization follows the admin model | Design | Pending |
| BASE-04 | P1: Authorization follows the admin model | Design | Implementing |
| BASE-05 | P1: Authorization follows the admin model | Design | Implementing |
| BASE-06 | P1: Authorization follows the admin model | Design | Implementing |
| BASE-07 | P1: Authorization follows the admin model | Design | Pending |
| BASE-08 | P1: Authorization follows the admin model | Design | Implementing |
| BASE-09 | P1: Authorization follows the admin model | Design | Pending |
| BASE-10 | P1: Authorization follows the admin model | Design | Implementing |
| BASE-11 | P1: Authorization follows the admin model | Design | Implementing |
| BASE-12 | P1: Authorization follows the admin model | Design | Implementing |
| BASE-13 | P1: Authorization follows the admin model | Design | Pending |
| BASE-14 | P1: Schema is controlled by migrations | Design | Verified |
| BASE-15 | P1: Schema is controlled by migrations | Design | Verified |
| BASE-16 | P1: Schema is controlled by migrations | Design | Verified |
| BASE-17 | P1: Schema is controlled by migrations | Design | Verified |
| BASE-18 | P2: The first admin is provisioned by a command | Design | Pending |
| BASE-19 | P2: The first admin is provisioned by a command | Design | Pending |
| BASE-20 | P2: The first admin is provisioned by a command | Design | Pending |

**ID format:** `BASE-[NUMBER]`

**Status values:** Pending → In Design → In Tasks → Implementing → Verified

**Coverage:** 20 total, 0 mapped to tasks, 20 unmapped (Tasks phase pending)

---

## Sources

- Discovery session, 2026-12-07 - scope is the base API only; admin manages users, a user edits only their own profile; migrations from the start.
- `user.controller.ts:37` - `AuthGuard` on the whole controller, no role check.
- `user.controller.ts:165` - the request body reaches `user.service.ts:60` as the column and value.
- `app.module.ts:39` - `synchronize: true`.
- `user.entity.ts:66` - `role` is `varchar(5)`, default `user`.
- `auth.controller.ts:128` - `whoIAm` returns the id only.

---

## Success Criteria

- [ ] Every non-admin combination of create, delete, promote and cross-user read returns 403 and leaves the database unchanged.
- [ ] A database created only by migrations matches the entities, and a second `migration:run` is a no-op.
- [ ] A fresh environment reaches a working admin login using only `.env` and `yarn migration:run && yarn seed:admin`.
- [ ] The e2e suite runs against PostgreSQL and covers all 20 requirements.
