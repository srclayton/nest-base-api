# M2 — Controlled Role Enum and Last Login Specification

**Approved**: 2026-12-21 - user: "Sim"

## Problem Statement

After the M1 hardening, the `user.role` column is `varchar(20)` and the create path accepts any string up to 20 characters, while the patch path is already restricted to the `z.enum(['user', 'admin'])` domain. The M1 Verifier flagged that the widened column left the create path looser than the controlled domain: a create with `role: 'superadmin'` passed validation and failed only against the column width. A controlled enum is needed so that only valid roles can exist and be assigned.

Separately, the authentication tables carry `createdAt`, `updatedAt` and `deletedAt` but no `lastLoginAt`, leaving login history outside the operational record.

## Goals

- [ ] The `role` is a controlled enum with values `user` and `admin`, enforced by the database, the create path and the patch path.
- [ ] A successful login records `lastLoginAt` on the user.

## Out of Scope

| Feature | Reason |
| --- | --- |
| OTP expiry, rate limiting, enumeration-safe auth responses | M2 hardening milestone — separate spec |
| Redis role cache, distributed throttling | M3 — triggered by multiple instances or a measured cost |
| Password policy, refresh-token rotation | Not requested; separate hardening |
| Introducing roles beyond `user` and `admin` | The enum is first-class; a new domain value arrives through a new migration and a new decision, not through widening |
| Multi-tenancy | No second tenant exists |
| Domain endpoints (quote, catalog, recipe) | This repository is the base API only |
| Public registration | AD-002: an admin provisions users |

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Enum storage | Native PostgreSQL enum | The user directed "trocar `varchar(20)` por um enum controlado"; the native enum keeps the domain inside the database | default |
| Enum values | `user` and `admin` | The values the existing Zod enum already fixed | y |
| Create-path re-tightening | After the enum exists, the create path accepts only `user` and `admin` (outside the domain returns 422) | The M1 Verifier finding F2 made the over-loose create path the problem; the enum is the controlled boundary | y |
| Last-login semantics | `lastLoginAt` is written only on a successful login; failed logins leave it untouched | Telemetry only; no security implication assumed | default |
| Migration of the role column | Applied through a new TypeORM migration; existing development databases are dropped before it (`docker compose down -v`) | Same discipline as M1 (AD-003) | default |
| `lastLoginAt` placement | New nullable `timestamp` column on the `user` entity and table | Minimal telemetry addition, no behaviour change to login itself beyond the write | default |

**Open questions:** none - all resolved or logged above.

## User Stories

### P1: The role is a controlled enum ⭐ MVP

**User Story**: As the operator of a forked project, I want the user role to be a controlled enum, so that only valid roles can exist and be assigned.

**Why P1**: The M1 Verifier closed the authorization work but proved the 20-character column through a raw SQL insert and left the create path looser than the controlled domain.

**Acceptance Criteria**:

1. WHEN an admin creates a user with a role outside {`user`, `admin`} THEN the system SHALL return 422 and create no user. <!-- unwanted-behavior -->
2. WHEN the initial migration runs on an empty database THEN the system SHALL create the `user` table whose `role` column accepts only the values `user` and `admin`. <!-- event-driven -->

**Independent Test**: Seed an admin, create a user with `role: 'superadmin'` through the API, expect 422 and no row; then create one with `role: 'admin'` and expect 201.

---

### P2: Successful logins are recorded

**User Story**: As the operator of a forked project, I want successful logins to be recorded in `lastLoginAt`, so that login history is observable without guessing from `updatedAt`.

**Why P2**: `updatedAt` moves on profile updates, not only on login.

**Acceptance Criteria**:

1. WHEN a user logs in successfully THEN the system SHALL set the user's `lastLoginAt` to the current time. <!-- event-driven -->
2. IF a login attempt fails THEN the system SHALL leave the user's `lastLoginAt` unchanged. <!-- unwanted-behavior -->

**Independent Test**: Log in as a seeded user and read the user record, expecting `lastLoginAt` set; then fail a login and expect it unchanged.

## Edge Cases

- IF an admin creates a user without a `role` THEN the system SHALL default to `user`.
- WHEN a successful login updates `lastLoginAt` THEN the system SHALL also refresh `updatedAt`, keeping the two timestamps coherent.

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------ |
| BASE-21 | P1: The role is a controlled enum ⭐ MVP | Design | Pending |
| BASE-22 | P1: The role is a controlled enum ⭐ MVP | Design | Pending |
| BASE-23 | P2: Successful logins are recorded | Design | Pending |
| BASE-24 | P2: Successful logins are recorded | Design | Pending |

**ID format:** `BASE-[NUMBER]`

**Status values:** Pending → In Design → In Tasks → Implementing → Verified

**Coverage:** 4 total, 0 mapped to tasks, 4 unmapped (Tasks phase pending)

## Sources

- M1 Verifier finding F2 (BASE-16) — the widened `varchar(20)` left the create path loose.
- M1 decisions AD-002 (admin manages users) and AD-003 (migrations from the start).

## Success Criteria

- [ ] The `role` column is constrained to the `user`/`admin` enum and the create path rejects any other value with 422.
- [ ] `lastLoginAt` is set on successful login and untouched on failure.

## Proposed Implementation Order

Derived from the spec and the existing M1 foundations (migrations, guards, harness, seed):

1. New TypeORM migration constraining/replacing the `user.role` column to the controlled enum; entity updated.
2. Create path re-tightened to `z.enum(['user', 'admin'])` (replacing the `max(20)` string validation).
3. `lastLoginAt` migration + nullable timestamp on the `user` entity; `AuthService.login` writes it on success.
4. E2E and unit tests for the enum boundaries and the last-login write; gates: build, unit, e2e.
