# M2 — Hardened Auth Design

**Spec**: `.specs/features/m2-hardened-auth/spec.md`
**Status**: Approved (pending task approval)

---

## Architecture Overview

Four cohesive additions harden the existing NestJS + Fastify + TypeORM template with zero new npm dependencies:

1. **Startup Environment Validation** (`src/config/env.ts`) — Zod schema passed to `ConfigModule.forRoot({ isGlobal: true, validate: validateEnv })`. Validates every required runtime key and positive-integer bound before the app accepts traffic (`AD-009`).
2. **OTP Expiry** (`src/database/migrations/4-add-otp-expires-at.ts`, `OneTimePassword.expiresAt`, `AuthService`) — persists `expiresAt = now + OTP_TTL_MINUTES * 60_000` and rejects rows where `expiresAt <= now`.
3. **Enumeration-Safe Auth Responses** (`AuthController`, `AuthService`) — identical `401` JSON for missing/wrong/inactive login attempts and identical `202` JSON for missing/active/inactive/mailer-failure `forgotPassword` calls (`AD-004`).
4. **In-Memory Per-IP Rate Limiting** (`RateLimitService`, `RateLimitGuard`, `@RateLimit`) — global `APP_GUARD` backed by an in-process `Map`, reading thresholds/windows from `ConfigService` (`AD-005`, `AD-009`).

```mermaid
sequenceDiagram
    participant C as Client
    participant G as RateLimitGuard (APP_GUARD)
    participant S as RateLimitService (Map)
    participant A as AuthController
    participant AS as AuthService
    participant DB as PostgreSQL
    participant M as EmailService

    C->>G: POST /auth/login or /auth/forgotPassword
    G->>S: consume(scope, req.ip, max, windowSeconds)
    alt limit exceeded
        S-->>G: { allowed: false, retryAfterSeconds }
        G-->>C: 429 + Retry-After header
    else allowed
        S-->>G: { allowed: true }
        G->>A: proceed to handler
        alt login
            A->>A: Zod validate (422 on invalid)
            A->>AS: findUser + isActive check
            A->>AS: compare password or non-expired OTP
            alt missing / inactive / invalid / expired
                A-->>C: 401 { statusCode: 401, message: "Invalid credentials" }
            else valid
                A->>DB: touchLastLogin
                A-->>C: 200 { statusCode: 200, otp }
            end
        else forgotPassword
            A->>A: Zod validate (422 on invalid)
            A->>AS: findUserByProperty(property, value)
            opt user exists and isActive
                A->>AS: deactivate previous OTPs + create OTP (expiresAt)
                A->>M: sendEmail (errors caught & logged)
            end
            A-->>C: 202 { statusCode: 202, message: "If the account exists, a temporary password has been sent." }
        end
    end
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
| --- | --- | --- |
| `ConfigModule` / `ConfigService` | `@nestjs/config` (already in `src/app.module.ts`) | Enable `isGlobal: true` and pass `validate: validateEnv` |
| `zod` | `package.json` (`^3.23.8`) | Define env schema and reuse existing DTO schemas |
| `AuthController` / `AuthService` | `src/auth/` | Extend login, forgotPassword, changePassword, and OTP repository methods |
| `OneTimePassword` | `src/user/entities/one-time-password.entity.ts` | Add non-null `expiresAt` timestamp column |
| Migration template | `src/database/migrations/3-add-last-login-at.ts` | Follow identical TypeORM migration class pattern for `4-add-otp-expires-at.ts` |
| Test harness | `test/support/database.ts` | Reuse `createTestApp()`, `resetDatabase()`, `truncate()` |

### Integration Points

| System | Integration Method |
| --- | --- |
| `AppModule` | `ConfigModule.forRoot({ isGlobal: true, validate: validateEnv })` and `APP_GUARD` provider for `RateLimitGuard` |
| `AuthModule` | Provides `RateLimitService` (or global `RateLimitModule` imported by `AppModule`) |
| `main.ts` | Read `PORT` and `API_CORS_ORIGIN` from `ConfigService` instead of raw `process.env` |
| PostgreSQL | New migration `4-add-otp-expires-at.ts` adds `one_time_password."expiresAt"` |

---

## Components

### Environment Validator (`validateEnv`)

- **Purpose**: Validates every required runtime `.env` variable at boot and returns parsed typed values without exposing secret values.
- **Location**: `src/config/env.ts`
- **Interfaces**:
  - `validateEnv(config: Record<string, unknown>): EnvConfig` — throws `Error` listing all missing/invalid keys (never values) on failure.
  - `EnvConfig` — inferred TypeScript type from Zod schema with numeric fields coerced to `number`.
- **Dependencies**: `zod`
- **Reuses**: Existing `zod` dependency and `@nestjs/config` validation hook.

### `OneTimePassword` Expiry

- **Purpose**: Stores and enforces the 15-minute (or `.env`-configured) TTL for temporary passwords.
- **Location**: `src/database/migrations/4-add-otp-expires-at.ts`, `src/user/entities/one-time-password.entity.ts`, `src/auth/auth.service.ts`
- **Interfaces**:
  - `createTemporaryPassword(data: User)` — computes `expiresAt = new Date(Date.now() + ttlMinutes * 60_000)` using `ConfigService.getOrThrow<number>('OTP_TTL_MINUTES')` and saves.
  - `findTemporaryPassword(user: User)` — selects `password`, `id`, `expiresAt`; returns `{ statusCode: HttpStatus.NOT_FOUND }` when absent or `expiresAt.getTime() <= Date.now()`.
  - `deleteTemporaryPassword(user: User)` — deactivates active OTPs (`isActive: false`, `deletedAt: new Date()`), safe even when 0 rows are affected when called during `forgotPassword` replacement.
- **Dependencies**: `ConfigService`, `Repository<OneTimePassword>`
- **Reuses**: Existing `OneTimePassword` repository and `AuthService` methods.

### Enumeration-Safe Auth Handlers

- **Purpose**: Ensures `login` and `forgotPassword` return indistinguishable responses across account existence, active state, and email delivery failure.
- **Location**: `src/auth/auth.controller.ts`, `src/auth/auth.service.ts`
- **Interfaces**:
  - `AuthService.findUserForForgotPassword(dto: ForgotPasswordAuthDto): Promise<User | null>` — looks up strictly by `{ [dto.property]: dto.value }` selecting `['id', 'email', 'isActive']`.
  - `AuthController.login` — sends `401` `{ statusCode: 401, message: 'Invalid credentials' }` for `!user`, `!user.isActive`, invalid password + missing/expired/invalid OTP.
  - `AuthController.forgotPassword` — always sends `202` `{ statusCode: 202, message: 'If the account exists, a temporary password has been sent.' }`; wraps OTP replacement, creation, and email sending in `try/catch` and logs errors via NestJS `Logger.error` without leaking secrets or OTP values.
  - `AuthController.changePassword` — sends `401` `{ statusCode: 401, message: 'Invalid credentials' }` when password is wrong and OTP is missing or expired.
- **Dependencies**: `AuthService`, `EmailService`, `UserService`
- **Reuses**: Existing Fastify `res.status(...).send(...)` pattern and Zod validation schemas.

### In-Memory Per-IP Rate Limiting

- **Purpose**: Enforces global, `login`, and `forgotPassword` per-IP fixed-window counters in process memory using `.env` limits.
- **Location**: `src/common/rate-limit/rate-limit.service.ts`, `src/common/rate-limit/rate-limit.decorator.ts`, `src/common/rate-limit/rate-limit.guard.ts`, `src/common/rate-limit/rate-limit.module.ts`
- **Interfaces**:
  - `RateLimitService.consume(bucket: string, ip: string, max: number, windowSeconds: number): { allowed: boolean; retryAfterSeconds: number }`
  - `RateLimitService.reset(): void` — clears in-memory buckets (used by e2e tests between test cases).
  - `@RateLimit(scope: 'global' | 'login' | 'forgotPassword')` — sets route metadata; default scope is `'global'`.
  - `RateLimitGuard.canActivate(context: ExecutionContext): boolean` — resolves scope, reads `max`/`windowSeconds` from `ConfigService`, calls `consume`, sets `Retry-After` header and throws `HttpException(..., HttpStatus.TOO_MANY_REQUESTS)` when denied.
- **Dependencies**: `Reflector`, `ConfigService`
- **Reuses**: Standard NestJS `APP_GUARD` + `SetMetadata` pattern already used by `RolesGuard`.

---

## Data Models

### `one_time_password` Table Addition

```sql
ALTER TABLE "one_time_password"
ADD COLUMN "expiresAt" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP;
```

- Using `DEFAULT CURRENT_TIMESTAMP` safely backfills any pre-existing rows as already expired (fail-closed) rather than granting them infinite lifetime.
- `AuthService.createTemporaryPassword` always sets `expiresAt` explicitly to `now + OTP_TTL_MINUTES * 60_000`.

### `EnvConfig` Schema Keys

| Group | Keys | Validation |
| --- | --- | --- |
| Database | `DB_TYPE`, `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_DATABASE` | non-empty string |
| Database port | `DB_PORT` | positive integer (`>= 1`) |
| App | `PORT` | positive integer (`>= 1`) |
| CORS | `API_CORS_ORIGIN` | non-empty string |
| Email | `EMAIL_FROM_NAME`, `EMAIL_FROM_ADDRESS`, `EMAIL_HOST`, `EMAIL_SECURE`, `EMAIL_USER`, `EMAIL_PASS` | non-empty string |
| Email port | `EMAIL_PORT` | positive integer (`>= 1`) |
| Email optional | `EMAIL_CCO_ADDRESS` | optional string |
| JWT | `JWT_PUBLIC_ACCESS_TOKEN`, `JWT_PRIVATE_ACCESS_TOKEN`, `JWT_PUBLIC_REFRESH_TOKEN`, `JWT_PRIVATE_REFRESH_TOKEN` | non-empty string |
| OTP | `OTP_TTL_MINUTES` | positive integer (`>= 1`) |
| Rate limits | `RATE_LIMIT_GLOBAL_MAX`, `RATE_LIMIT_GLOBAL_WINDOW_SECONDS`, `LOGIN_RATE_LIMIT_MAX`, `LOGIN_RATE_LIMIT_WINDOW_SECONDS`, `FORGOT_PASSWORD_RATE_LIMIT_MAX`, `FORGOT_PASSWORD_RATE_LIMIT_WINDOW_SECONDS` | positive integer (`>= 1`) |

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
| --- | --- | --- |
| Missing/empty/invalid `.env` variable at boot | `validateEnv` throws listing only offending key names | Process fails fast before listening; no secret values logged |
| Login unknown user / wrong password / inactive user / expired OTP | `res.status(401).send({ statusCode: 401, message: 'Invalid credentials' })` | Identical `401` body; `lastLoginAt` untouched |
| `forgotPassword` missing/inactive user | Returns generic `202` immediately | Identical `202` body; no OTP or email created |
| `forgotPassword` email/OTP error for existing user | Caught, logged via `Logger.error`, returns generic `202` | Identical `202` body; no `500` leak |
| `changePassword` wrong password + missing/expired OTP | `res.status(401).send({ statusCode: 401, message: 'Invalid credentials' })` | Password unchanged |
| Rate limit exceeded | Sets `Retry-After` header (ceil seconds left) and returns `429` | Client told how long to wait; other IPs unaffected |

---

## Risks & Concerns

| Concern | Location | Impact | Mitigation |
| --- | --- | --- | --- |
| Existing e2e suites share one `app` and IP (`127.0.0.1`) | `test/user.e2e-spec.ts`, `test/auth.e2e-spec.ts` | More than 5 logins within 60s would trigger `429` in unrelated tests | Call `app.get(RateLimitService).reset()` in `beforeEach` of those suites (keeps production limits untouched) |
| Spoofable `X-Forwarded-For` header | `src/common/rate-limit/rate-limit.guard.ts` | Clients could bypass IP limits if headers were trusted blindly | Read Fastify's `request.ip` with default `trustProxy: false`; multi-IP e2e tests use `app.inject({ remoteAddress })` |
| Unbounded `Map` growth in long-running process | `src/common/rate-limit/rate-limit.service.ts` | Expired buckets could accumulate memory | Prune expired entries lazily on write/check when past `resetAt` |
| Local `.env` missing new keys | `backend/.env` | Boot and e2e fail validation until keys are present | Add the 7 new keys to `.env.example` and document/set them locally before running e2e |
| `forgotPassword` deleting expired OTPs | `src/auth/auth.controller.ts:156` | Old code skipped deletion when `findTemporaryPassword` returned `404` | Call `deleteTemporaryPassword(user)` unconditionally before creating the new OTP and ignore 0 affected rows |

---

## Tech Decisions

| Decision | Choice | Rationale |
| --- | --- | --- |
| Rate-limiter implementation | Custom NestJS `APP_GUARD` + `Map` instead of `@nestjs/throttler` | Zero new dependencies, explicit `Retry-After`, easy `reset()` for e2e tests, straightforward M3 swap to Redis-primary + in-memory fallback |
| Env validator | Zod schema inside `ConfigModule.forRoot({ isGlobal: true, validate })` | Reuses already-installed `zod` and `@nestjs/config`; strict fail-fast without echoing values |
| Multi-IP e2e test technique | Fastify `app.inject({ remoteAddress })` | Exercises real `request.ip` isolation without enabling `trustProxy` |
| `EMAIL_CCO_ADDRESS` & `ADMIN_*` | `EMAIL_CCO_ADDRESS` optional; `ADMIN_*` seed-CLI-only | Matches existing code contracts in `auth.controller.ts` and `admin.seed.ts` |
