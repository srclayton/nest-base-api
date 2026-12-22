# M6 — Swagger/OpenAPI Accuracy Design

**Spec**: `.specs/features/m6-swagger-openapi-accuracy/spec.md`
**Status**: Approved

---

## Architecture Overview

M6 centralizes OpenAPI document construction in a single helper `buildSwaggerDocument(app, configService)` (`src/config/swagger.ts`), consumed identically by production bootstrap (`src/main.ts`) and e2e tests (`test/support/database.ts` + `test/openapi.e2e-spec.ts`). Runtime `401` and `429` error bodies are standardized to include `error` so every error response matches `ErrorCommonDto`. Explicit DTOs and accurate Zod-aligned `@ApiProperty` metadata decorate all 14 routes across `AppController`, `HealthController`, `AuthController`, and `UserController`. Global correlation headers (`x-request-id`, `x-correlation-id`) are injected deterministically by `buildSwaggerDocument()`, while rate-limited routes declare `429` + `Retry-After` via a reusable `@ApiRateLimited()` decorator.

Active decisions conformed to:
- **AD-002**: `PatchUserDto` documents `role` as admin-only; `UserController` documents `403` on every `/user/*` route.
- **AD-004**: `POST /auth/login` and `POST /auth/changePassword` (expired OTP) emit identical `401` `{ statusCode: 401, error: 'Unauthorized', message: 'Invalid credentials' }`; `POST /auth/forgotPassword` returns generic `202`.
- **AD-007**: OpenAPI invariants and `401`/`429` payloads are proved by e2e tests against the real Nest + Fastify app (`test/openapi.e2e-spec.ts`, `test/auth.e2e-spec.ts`, `test/rate-limit.e2e-spec.ts`).
- **AD-009**: `info.title` reads `SERVICE_NAME` from `ConfigService` (no hardcoded service name).
- **AD-011**: `x-request-id` and `x-correlation-id` headers match `registerRequestLoggingHooks` verbatim.

```mermaid
flowchart TD
    Main["src/main.ts"] --> Builder["buildSwaggerDocument(app, configService)"]
    TestApp["test/support/database.ts (createTestApp)"] --> Builder
    Config["ConfigService (SERVICE_NAME)"] --> Builder
    Pkg["package.json (version)"] --> Builder
    Builder --> Schemes["Cookie securitySchemes (accessToken, refreshToken)"]
    Builder --> Tags["Document tags (app, health, auth, user)"]
    Builder --> Headers["applyCorrelationHeaders (x-request-id, x-correlation-id)"]
    Controllers["App / Health / Auth / User Controllers"] --> Builder
    RateDec["@ApiRateLimited()"] --> Controllers
    DTOs["Explicit Request / Response / Error DTOs"] --> Controllers
    TestApp --> Spec["GET /api-json (test/openapi.e2e-spec.ts)"]
```

```mermaid
sequenceDiagram
    participant C as Client / Contract Test
    participant F as Fastify onRequest Hook
    participant G as RateLimitGuard / AuthGuard
    participant H as Route Handler
    C->>F: Request (optional x-request-id, x-correlation-id)
    F->>G: Attach x-request-id & x-correlation-id to reply
    alt Rate limit exceeded
        G-->>C: 429 { statusCode: 429, error: "Too Many Requests", message: "Too many requests" } + Retry-After
    else Invalid credentials / expired OTP
        H-->>C: 401 { statusCode: 401, error: "Unauthorized", message: "Invalid credentials" }
    else Valid request
        H-->>C: 200/201/202 DTO payload (+ Set-Cookie on login/refreshToken)
    end
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
| --- | --- | --- |
| `ErrorCommonDto` / `ErrorCodes` | `src/common/dto/error-common.dto.ts` | Extend `ErrorCodes` with `FORBIDDEN = 403` and `TOO_MANY_REQUESTS = 429`; reference as `type: ErrorCommonDto` on documented `401`/`403`/`404`/`409`/`422`/`429`/`500` responses |
| `ResponseLoginAuthDto` | `src/auth/dto/response-login-auth.dto.ts` | Keep unchanged; attach `Set-Cookie` response headers on `POST /auth/login` |
| `ResponseCreateUserDto`, `ResponseGetByIdUserDto`, `ResponseUserDto` | `src/user/dto/*.ts` | Keep runtime shapes unchanged; add enum `['user', 'admin']` on `UserDto.role` and accurate example on `ResponseUserDto` |
| `request-logging.hooks.ts` | `src/common/logging/request-logging.hooks.ts` | Source of truth for `x-request-id` and `x-correlation-id` header names and `^[A-Za-z0-9_-]{1,128}$` pattern |
| `RateLimitGuard` / `@SkipRateLimit()` | `src/common/rate-limit/rate-limit.guard.ts` | Standardize `429` body with `error: 'Too Many Requests'`; align `@ApiRateLimited()` with every route lacking `@SkipRateLimit()` |
| `createTestApp()` | `test/support/database.ts` | Mount Swagger via `buildSwaggerDocument(app, configService)` + `SwaggerModule.setup('api', app, document)` so `GET /api-json` is live in e2e tests |

### Integration Points

| System | Integration Method |
| --- | --- |
| Fastify + `@nestjs/swagger` | `SwaggerModule.setup('api', app, buildSwaggerDocument(app, configService))` serves `/api` and `/api-json` |
| Zod runtime validation | DTO `@ApiProperty` bounds mirror inline Zod schemas verbatim (`auth.controller.ts`, `auth.service.ts`, `user.controller.ts`, `user.service.ts`) |
| `package.json` | Read via `fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf8')` (works in both `src/config/swagger.ts` and compiled `dist/config/swagger.js` without changing `tsconfig.json`) |

---

## Components

### `buildSwaggerDocument` Helper

- **Purpose**: Build the canonical OpenAPI 3.0 document shared between `main.ts` and `test/openapi.e2e-spec.ts`.
- **Location**: `src/config/swagger.ts`
- **Interfaces**:
  - `readPackageVersion(): string` - reads `version` from `package.json` at `path.resolve(__dirname, '../../package.json')`
  - `applyCorrelationHeaders(document: OpenAPIObject): OpenAPIObject` - adds optional `x-request-id` and `x-correlation-id` request header parameters (once per operation, avoiding duplicates) and `x-request-id`/`x-correlation-id` response headers to every documented response status on every path/method
  - `buildSwaggerDocument(app: INestApplication, configService: ConfigService): OpenAPIObject` - configures `DocumentBuilder` with:
    - `.setTitle(configService.getOrThrow<string>('SERVICE_NAME'))`
    - `.setDescription('REST API base template providing cookie-based RS256 authentication, RBAC user management, Redis-backed rate limiting, and health probes.')`
    - `.setVersion(readPackageVersion())`
    - `.addCookieAuth('accessToken', { type: 'apiKey', in: 'cookie', name: 'accessToken', description: 'RS256 access token httpOnly cookie' }, 'accessToken')`
    - `.addCookieAuth('refreshToken', { type: 'apiKey', in: 'cookie', name: 'refreshToken', description: 'RS256 refresh token httpOnly cookie' }, 'refreshToken')`
    - `.addTag('app', 'Service root endpoint')`
    - `.addTag('health', 'Liveness and readiness probes')`
    - `.addTag('auth', 'Cookie-based authentication and password recovery')`
    - `.addTag('user', 'User management and profile updates')`
    - Calls `SwaggerModule.createDocument(app, config)` and passes result through `applyCorrelationHeaders(document)`
- **Dependencies**: `@nestjs/swagger`, `@nestjs/config`, `node:fs`, `node:path`
- **Reuses**: `SERVICE_NAME` env convention (`AD-009`) and `request-logging.hooks.ts` header names (`AD-011`)

### `@ApiRateLimited()` Decorator

- **Purpose**: Consistently declare HTTP `429` (`ErrorCommonDto`) and the `Retry-After` response header on rate-limited routes or controllers.
- **Location**: `src/common/swagger/api-rate-limited.decorator.ts`
- **Interfaces**:
  - `RETRY_AFTER_HEADER` - OpenAPI header definition (`description: 'Seconds to wait before retrying the request'`, `schema: { type: 'integer', minimum: 1, example: 60 }`)
  - `ApiRateLimited(): MethodDecorator & ClassDecorator` - wraps `applyDecorators(ApiResponse({ status: HttpStatus.TOO_MANY_REQUESTS, description: 'Too many requests', type: ErrorCommonDto, headers: { 'Retry-After': RETRY_AFTER_HEADER } }))`
- **Dependencies**: `@nestjs/common`, `@nestjs/swagger`
- **Reuses**: `ErrorCommonDto`

### Standardized Runtime Error Payloads

- **Purpose**: Ensure `401` and `429` responses match `ErrorCommonDto` (`{ statusCode, error, message }`).
- **Locations**:
  - `src/common/dto/error-common.dto.ts` — add `FORBIDDEN = 403` and `TOO_MANY_REQUESTS = 429` to `ErrorCodes`.
  - `src/common/rate-limit/rate-limit.guard.ts` — include `error: 'Too Many Requests'` in the thrown `HttpException` payload.
  - `src/auth/auth.controller.ts` — include `error: 'Unauthorized'` in `INVALID_CREDENTIALS_BODY`.
- **Dependencies**: Existing `@nestjs/common` `HttpStatus`
- **Reuses**: `ErrorCommonDto`

### New Response DTOs

- **Purpose**: Replace untyped Swagger responses with explicit schemas matching actual runtime payloads.
- **Locations**:
  - `src/health/dto/health-response.dto.ts`:
    - `HealthLivenessDto`: `{ status: 'ok', uptimeSeconds: number, timestamp: string (date-time) }`
    - `HealthDatabaseCheckUpDto`: `{ database: 'up' }`
    - `HealthReadinessDto`: `{ status: 'ok', checks: HealthDatabaseCheckUpDto }`
    - `HealthDatabaseCheckDownDto`: `{ database: 'down' }`
    - `HealthReadinessErrorDto`: `{ status: 'error', checks: HealthDatabaseCheckDownDto }`
  - `src/auth/dto/response-auth.dto.ts`:
    - `ResponseWhoIAmDataDto`: `{ id: string (uuid), role: 'user' | 'admin' }`
    - `ResponseWhoIAmDto`: `{ statusCode: 200, message: ResponseWhoIAmDataDto }`
    - `ResponseForgotPasswordDto`: `{ statusCode: 202, message: 'If the account exists, a temporary password has been sent.' }`
    - `ResponseStatusDto`: `{ statusCode: 200 }`
- **Dependencies**: `@nestjs/swagger`, `userRole` enum (reused from `src/user/dto/create-user.dto.ts`)
- **Reuses**: Existing `dto/response-*.dto.ts` naming style

### Updated Request & Response DTOs (Zod-Aligned)

| DTO | File | Changes |
| --- | --- | --- |
| `SignInAuthDto` | `src/auth/dto/sign-in-auth.dto.ts` | `username`: `minLength: 4`, `maxLength: 50`; `password`: `minLength: 1`, `maxLength: 24` |
| `ForgotPasswordAuthDto` | `src/auth/dto/forgot-password-auth.dto.ts` | Fix `property` description (`'Lookup field used to find the account'`, enum `['username', 'email']`); `value`: `minLength: 4`, `maxLength: 50`, note email format required when `property` is `'email'` |
| `ChangePasswordAuthDto` | `src/auth/dto/change-password-auth.dto.ts` | `password`: `'Current password or active one-time password (OTP)'`, `minLength: 8`, `maxLength: 24`; `newPassword`: `minLength: 8`, `maxLength: 24` |
| `CreateUserDto` | `src/user/dto/create-user.dto.ts` | `username`: `@ApiPropertyOptional({ type: String, nullable: true, minLength: 3, maxLength: 50 })`; `name`: `minLength: 3`, `maxLength: 100`; `password`: `minLength: 8`, `maxLength: 24`; `email`: `format: 'email'`; `role`: `@ApiPropertyOptional({ enum: userRole, default: userRole.USER, example: userRole.USER })` (removes `'Admin|User'`) |
| `PatchUserDto` | `src/user/dto/patch-user.dto.ts` | `property`: enum `['name', 'email', 'role']` (`role` is admin-only); `value`: `minLength: 3`, `maxLength: 100`, description documenting per-property rules (`name`: 3–100 chars; `email`: valid email, 3–50 chars; `role`: `'user'` or `'admin'`, admin-only) |
| `UserDto` | `src/user/dto/response-get-by-id-user.dto.ts` | `role`: `enum: userRole`, `example: userRole.ADMIN` |
| `ResponseUserDto` | `src/user/dto/response-user.dto.ts` | `message`: `example: 'User updated'` (replaces `'Something worked'`) |

### Removed Dead Artifacts

- Delete `src/auth/dto/response-login-forbidden-auth.dto.ts` (stale `403` example superseded by `AD-004`).
- Delete `src/user/dto/update-user.dto.ts` and remove its import + dead `update(id: number, updateUserDto: UpdateUserDto)` stub from `src/user/user.service.ts`.

### Route-by-Route OpenAPI Contract Matrix (All 14 Routes)

| Method & Path | Tag | Security | Rate Limit (`429` + `Retry-After`) | Success Status / Body / Headers | Error Statuses (`ErrorCommonDto` except `/health/ready` `503`) |
| --- | --- | --- | --- | --- | --- |
| `GET /` | `app` | public | yes | `200` string (`'Hello World!'`) | `429` |
| `GET /health` | `health` | public | no (`@SkipRateLimit`) | `200` `HealthLivenessDto` | — |
| `GET /health/ready` | `health` | public | no (`@SkipRateLimit`) | `200` `HealthReadinessDto` | `503` `HealthReadinessErrorDto` |
| `POST /auth/login` | `auth` | public | yes (`login`) | `200` `ResponseLoginAuthDto` + `Set-Cookie` | `401`, `422`, `429`, `500` |
| `POST /auth/logout` | `auth` | `accessToken` | yes | `200` empty body + `Set-Cookie` (clears cookies) | `401`, `403`, `429`, `500` |
| `POST /auth/refreshToken` | `auth` | `refreshToken` | yes | `200` empty body + `Set-Cookie` | `401`, `403`, `429`, `500` |
| `POST /auth/whoIAm` | `auth` | `accessToken` | yes | `200` `ResponseWhoIAmDto` | `401`, `403`, `429`, `500` |
| `POST /auth/forgotPassword` | `auth` | public | yes (`forgotPassword`) | `202` `ResponseForgotPasswordDto` | `422`, `429`, `500` |
| `POST /auth/deleteOTP` | `auth` | `accessToken` | yes | `200` `ResponseStatusDto` (`@HttpCode(HttpStatus.OK)`) | `401`, `403`, `429`, `500` |
| `POST /auth/changePassword` | `auth` | `accessToken` | yes | `200` `ResponseStatusDto` (`@HttpCode(HttpStatus.OK)`) | `401`, `403`, `404`, `422`, `429`, `500` |
| `POST /user` | `user` | `accessToken` | yes | `201` `ResponseCreateUserDto` | `401`, `403`, `409`, `422`, `429`, `500` (no `404`) |
| `GET /user/:id` | `user` | `accessToken` | yes | `200` `ResponseGetByIdUserDto` | `401`, `403`, `404`, `422`, `429`, `500` (no `409`) |
| `PATCH /user/:id` | `user` | `accessToken` | yes | `200` `ResponseUserDto` | `401`, `403`, `404`, `409`, `422`, `429`, `500` |
| `DELETE /user/:id` | `user` | `accessToken` | yes | `200` `ResponseUserDto` (soft-delete `isActive: false`) | `401`, `403`, `404`, `409`, `422`, `429`, `500` |

Note: `POST /auth/login`, `POST /auth/refreshToken`, and `POST /auth/logout` already have `res.status(HttpStatus.OK)` — `@HttpCode(HttpStatus.OK)` ensures `@nestjs/swagger` does not emit a phantom `201` on `deleteOTP` or `changePassword` (or any `@Post` route lacking `@ApiResponse({ status: 200 })` override). Putting `@HttpCode(HttpStatus.OK)` on `deleteOTP` and `changePassword` satisfies SWAG-03 for both runtime and OpenAPI metadata.

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
| --- | --- | --- |
| Invalid login credentials or expired OTP on `changePassword` | `INVALID_CREDENTIALS_BODY` returns `401` `{ statusCode: 401, error: 'Unauthorized', message: 'Invalid credentials' }` | Uniform `ErrorCommonDto` payload; no account enumeration (`AD-004`) |
| Rate limit exceeded | `RateLimitGuard` sets `Retry-After` and throws `429` `{ statusCode: 429, error: 'Too Many Requests', message: 'Too many requests' }` | Uniform `ErrorCommonDto` payload with integer `Retry-After` |
| Missing/invalid token on `AuthGuard` routes | `401` (`'No token provided'` / `'Account is not active'`) or `403` (`JwtExceptionsFilter`) | Documented accurately with `ErrorCommonDto` and fixed typo |
| Zod validation error | `ZodExceptionsFilter` returns `422` `{ statusCode: 422, error: 'Unprocessable Entity', message }` | Accurate `422` description on all Zod-validated routes |
| Readiness probe database failure/timeout | `HealthService` throws `503` `{ status: 'error', checks: { database: 'down' } }` | Documented explicitly with `HealthReadinessErrorDto` |

---

## Risks & Concerns

| Concern | Location (file:line) | Impact | Mitigation |
| --- | --- | --- | --- |
| `tsconfig.json` lacks `resolveJsonModule` | `tsconfig.json` | Direct `import pkg from '../../package.json'` fails `tsc` | Read `package.json` via `fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf8')` — works in both `src/` and `dist/` |
| Existing `401`/`429` tests assert old `{ statusCode, message }` shape | `test/auth.e2e-spec.ts:17`, `test/rate-limit.e2e-spec.ts:71,107,168` | Adding `error` breaks those assertions until updated | Update assertions in the same tasks that change `RateLimitGuard` and `INVALID_CREDENTIALS_BODY` |
| `@nestjs/swagger` adds default `201` on `@Post()` methods if `@HttpCode(200)` is omitted | `src/auth/auth.controller.ts:250,264` | Phantom `201` remains alongside `200` in `/api-json` | Add `@HttpCode(HttpStatus.OK)` on `deleteOTP` and `changePassword`, and assert `responses['201']` is `undefined` in `test/openapi.e2e-spec.ts` |
| `UserController` class-level `404`/`409` leaks onto routes that never emit them | `src/user/user.controller.ts:50-64` | Misleading `404` on `POST /user` and `409` on `GET /user/:id` | Move `404` and `409` to method-level decorators only on routes that emit them |
| `createTestApp()` does not mount Swagger today | `test/support/database.ts:74-101` | `GET /api-json` returns `404` in e2e tests | Mount `SwaggerModule.setup('api', app, buildSwaggerDocument(app, configService))` inside `createTestApp()` |
| `UserService.findAll()` is dead code (not tied to `UpdateUserDto`) | `src/user/user.service.ts:91` | Out-of-scope change if touched | Explicitly leave `findAll()` untouched per spec Out of Scope |

---

## Tech Decisions (only non-obvious ones)

| Decision | Choice | Rationale |
| --- | --- | --- |
| Global correlation headers placement | Inject `x-request-id` and `x-correlation-id` request/response headers inside `applyCorrelationHeaders(document)` called by `buildSwaggerDocument()` | Zero decorator drift across all 14 routes and every status code (including future routes in forks) |
| `package.json` version lookup | `fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf8')` | Avoids modifying `tsconfig.json`; `src/config/swagger.ts` and `dist/config/swagger.js` sit at identical depth relative to `package.json` |
| Rate-limit Swagger decorator | `@ApiRateLimited()` reusable decorator in `src/common/swagger/api-rate-limited.decorator.ts` | Keeps `429` + `Retry-After` uniform without affecting `@SkipRateLimit()` routes (`/health`, `/health/ready`) |
| `Set-Cookie` documentation | Explicit `headers: { 'Set-Cookie': ... }` on `POST /auth/login` (sets cookies), `POST /auth/refreshToken` (rotates cookies), and `POST /auth/logout` (clears cookies) | Accurate cookie contract for generated clients and manual testing |
| Sub-agent orchestration model | Record `AD-012` in `.specs/STATE.md` | User requested keeping orchestrator + sub-agents + independent Verifier model in project memory |
