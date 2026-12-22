# M6 — Swagger/OpenAPI Accuracy Tasks

## Execution Protocol (MANDATORY -- do not skip)

Implement these tasks with the `tlc-spec-driven` skill: **activate it by name and follow its Execute flow and Critical Rules.** Do not search for skill files by filesystem path. The skill is the source of truth for the full flow (per-task cycle, sub-agent delegation, the walk, check_proofs, the Verifier and the screens sub-agent).

**If the skill cannot be activated, STOP and tell the user - do not proceed without it.**

---

**Design**: `.specs/features/m6-swagger-openapi-accuracy/design.md`
**Status**: Done
**Approved**: 2026-12-22 - user: "Aprovado, assim que finalizar design e taks pode iniciar o desenvolvimento com a regra anterior (inclusive se quiser manter isso memoria). Vc é o orquestrador e utiliza os subagents para desenvolver"
**Build**: `yarn build; yarn typecheck; yarn lint:check`
**Run unit**: `yarn test --runInBand --verbose`
**Run e2e**: `yarn test:e2e --runInBand --verbose`

---

## Test Coverage Matrix

> Generated from codebase, project guidelines, and spec - confirm before Execute. Guidelines found: `AGENTS.md`, `package.json` Jest config, `test/jest-e2e.json`, `.specs/STATE.md` (`AD-004`, `AD-007`, `AD-009`, `AD-011`, `AD-012`).

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| --- | --- | --- | --- | --- |
| Guards / rate limiting (`RateLimitGuard`) | unit + e2e | Exact `429` `{ statusCode, error, message }` body + `Retry-After` header across global, login, and forgotPassword scopes | `src/common/rate-limit/rate-limit.guard.spec.ts`, `test/rate-limit.e2e-spec.ts` | `yarn test --runInBand` + `yarn test:e2e --runInBand` |
| Controllers / HTTP contract (`AppController`, `HealthController`, `AuthController`, `UserController`) | e2e | All 14 routes: `GET /api-json` invariants (security schemes, status codes, headers, summaries, tags, DTO schemas, error bodies) + `401` runtime body equality | `test/openapi.e2e-spec.ts`, `test/auth.e2e-spec.ts` | `yarn test:e2e --runInBand` |
| Services (`UserService`) | unit | Existing service tests pass after removing dead `update()` stub | `src/user/user.service.spec.ts` | `yarn test --runInBand` |
| Swagger pure helpers (`src/config/swagger.ts`) | unit | `readPackageVersion()` matches `package.json` `version`; `applyCorrelationHeaders()` adds request/response headers without duplication | `src/config/swagger.spec.ts` | `yarn test --runInBand` |
| DTOs / decorators / bootstrap wiring / docs (`*.dto.ts`, `api-rate-limited.decorator.ts`, `main.ts`, `ROADMAP.md`) | none | Build gate only (DTO schemas are asserted end-to-end via `test/openapi.e2e-spec.ts`) | - | build gate only |

## Gate Check Commands

> Generated from codebase - confirm before Execute.

| Gate Level | When to Use | Command |
| --- | --- | --- |
| Quick | After tasks with unit tests only | `yarn test --runInBand` |
| Full | After tasks with e2e tests | `yarn test --runInBand && yarn test:e2e --runInBand` |
| Build | After DTO/decorator/wiring/doc-only tasks or phase completion | `yarn build && yarn typecheck && yarn lint:check` |

---

## Execution Plan

Phases are ordered and run sequentially - each phase completes before the next begins, and tasks within a phase execute in order.

### Phase 1: Uniform Error Payloads & Dead DTO Cleanup

Standardizes `401`/`429` error bodies to `ErrorCommonDto` and removes dead DTO artifacts.

```
T1 → T2 → T3 → T4 → T5
```

### Phase 2: Swagger Builder & New Response DTOs

Creates the shared `buildSwaggerDocument()` helper, `@ApiRateLimited()` decorator, and explicit response DTOs.

```
T6 → T7 → T8 → T9
```

### Phase 3: Existing DTO Schema Alignment

Aligns all existing request and response DTO decorators with the actual Zod schemas and enums.

```
T10 → T11 → T12 → T13 → T14 → T15 → T16
```

### Phase 4: Controller Decorators, Wiring, Contract E2E & Roadmap

Wires `buildSwaggerDocument()` into `main.ts` and `createTestApp()`, annotates all 14 routes with co-located `test/openapi.e2e-spec.ts` assertions, and marks M6 done in `ROADMAP.md`.

```
T17 → T18 → T19 → T20 → T21 → T22 → T23
```

---

## Task Breakdown

### T1: Extend `ErrorCodes` enum with `FORBIDDEN` and `TOO_MANY_REQUESTS`

**What**: Add `FORBIDDEN = 403` and `TOO_MANY_REQUESTS = 429` to `ErrorCodes` in `ErrorCommonDto` while preserving existing enum members.
**Where**: `src/common/dto/error-common.dto.ts`
**Depends on**: None
**Reuses**: `src/common/dto/error-common.dto.ts`
**Requirement**: SWAG-07, SWAG-08

**Done when**:

- [x] `ErrorCodes.FORBIDDEN === 403` and `ErrorCodes.TOO_MANY_REQUESTS === 429` are exported
- [x] Existing `500`, `404`, `401`, `409`, `422` members remain unchanged
- [x] Build gate passes: `yarn build && yarn typecheck && yarn lint:check`

**Tests**: none
**Gate**: build

**Commit**: `feat(common): add 403 and 429 to ErrorCodes enum`

---

### T2: Add `error: 'Too Many Requests'` to `RateLimitGuard` `429` payload

**What**: Include `error: 'Too Many Requests'` in `RateLimitGuard`'s `429` exception body and update unit and e2e assertions to expect the exact `{ statusCode, error, message }` shape.
**Where**: `src/common/rate-limit/rate-limit.guard.ts` (tests: `src/common/rate-limit/rate-limit.guard.spec.ts`, `test/rate-limit.e2e-spec.ts`)
**Depends on**: T1
**Reuses**: `src/common/rate-limit/rate-limit.guard.ts`
**Requirement**: SWAG-08

**Done when**:

- [x] `RateLimitGuard` throws `{ statusCode: 429, error: 'Too Many Requests', message: 'Too many requests' }` and sets `Retry-After`
- [x] `rate-limit.guard.spec.ts` asserts exact `getResponse()` equality for both global and scoped handlers
- [x] `test/rate-limit.e2e-spec.ts` asserts `{ statusCode: 429, error: 'Too Many Requests', message: 'Too many requests' }` in login, forgotPassword, and global tests
- [x] Full gate passes: `yarn test --runInBand && yarn test:e2e --runInBand`
- [x] Test count: all existing unit + e2e tests pass (no silent deletions)

**Tests**: e2e
**Gate**: full

**Commit**: `fix(rate-limit): include error field in 429 response body`

---

### T3: Add `error: 'Unauthorized'` to `INVALID_CREDENTIALS_BODY`

**What**: Include `error: 'Unauthorized'` in `INVALID_CREDENTIALS_BODY` inside `AuthController` and update `test/auth.e2e-spec.ts` to assert exact `{ statusCode, error, message }` equality.
**Where**: `src/auth/auth.controller.ts` (tests: `test/auth.e2e-spec.ts`)
**Depends on**: T2
**Reuses**: `src/auth/auth.controller.ts` (`INVALID_CREDENTIALS_BODY`)
**Requirement**: SWAG-07

**Done when**:

- [x] `INVALID_CREDENTIALS_BODY` equals `{ statusCode: 401, error: 'Unauthorized', message: 'Invalid credentials' }`
- [x] `test/auth.e2e-spec.ts` `INVALID_CREDENTIALS_BODY` includes `error: 'Unauthorized'` and all 401 login / expired-OTP changePassword tests pass
- [x] Full gate passes: `yarn test --runInBand && yarn test:e2e --runInBand`
- [x] Test count: all existing unit + e2e tests pass (no silent deletions)

**Tests**: e2e
**Gate**: full

**Commit**: `fix(auth): include error field in 401 invalid credentials body`

---

### T4: Delete dead `response-login-forbidden-auth.dto.ts`

**What**: Remove the unused stale `403` DTO file superseded by `AD-004`.
**Where**: `src/auth/dto/response-login-forbidden-auth.dto.ts` (delete)
**Depends on**: T3
**Reuses**: None
**Requirement**: SWAG-15

**Done when**:

- [x] `src/auth/dto/response-login-forbidden-auth.dto.ts` does not exist
- [x] Zero references to `response-login-forbidden-auth` or `ResponseLoginForbiddenAuthDto` exist in `src/` or `test/`
- [x] Build gate passes: `yarn build && yarn typecheck && yarn lint:check`

**Tests**: none
**Gate**: build

**Commit**: `chore(auth): remove unused ResponseLoginForbiddenAuthDto`

---

### T5: Delete dead `update-user.dto.ts` and `UserService.update()` stub

**What**: Delete `src/user/dto/update-user.dto.ts` and remove its import and dead `update(id: number, updateUserDto: UpdateUserDto)` stub from `UserService`, leaving `findAll()` untouched.
**Where**: `src/user/user.service.ts` (also deletes `src/user/dto/update-user.dto.ts`)
**Depends on**: T4
**Reuses**: `src/user/user.service.ts`
**Requirement**: SWAG-15

**Done when**:

- [x] `src/user/dto/update-user.dto.ts` does not exist
- [x] `UpdateUserDto` import and `update(id: number, updateUserDto: UpdateUserDto)` stub are removed from `src/user/user.service.ts`
- [x] `UserService.findAll()` remains untouched
- [x] Zero references to `update-user.dto` or `UpdateUserDto` exist in `src/` or `test/`
- [x] Quick gate passes: `yarn test --runInBand`
- [x] Build gate passes: `yarn build && yarn typecheck && yarn lint:check`

**Tests**: unit
**Gate**: quick

**Commit**: `chore(user): remove unused UpdateUserDto and dead update stub`

---

### T6: Create `@ApiRateLimited()` Swagger decorator

**What**: Create a reusable decorator documenting HTTP `429` with `ErrorCommonDto` and the `Retry-After` response header.
**Where**: `src/common/swagger/api-rate-limited.decorator.ts`
**Depends on**: T5
**Reuses**: `src/common/dto/error-common.dto.ts` (`ErrorCommonDto`)
**Requirement**: SWAG-06

**Done when**:

- [x] Exports `RETRY_AFTER_HEADER` and `ApiRateLimited()` usable on both classes and methods
- [x] Declares `429` with `type: ErrorCommonDto`, description `'Too many requests'`, and `headers: { 'Retry-After': ... }` (integer, `minimum: 1`)
- [x] Build gate passes: `yarn build && yarn typecheck && yarn lint:check`

**Tests**: none
**Gate**: build

**Commit**: `feat(swagger): add reusable ApiRateLimited decorator`

---

### T7: Create `buildSwaggerDocument()` helper and unit tests

**What**: Create `src/config/swagger.ts` exporting `readPackageVersion()`, `applyCorrelationHeaders()`, and `buildSwaggerDocument(app, configService)` with cookie `securitySchemes`, tags, metadata from `SERVICE_NAME` and `package.json`, and global `x-request-id`/`x-correlation-id` headers, plus pure unit tests.
**Where**: `src/config/swagger.ts` (tests: `src/config/swagger.spec.ts`)
**Depends on**: T6
**Reuses**: `src/common/logging/request-logging.hooks.ts` header names (`AD-011`)
**Requirement**: SWAG-01, SWAG-06, SWAG-14

**Done when**:

- [x] `readPackageVersion()` reads `version` from `package.json` using `fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf8')`
- [x] `buildSwaggerDocument()` sets `info.title` from `configService.getOrThrow('SERVICE_NAME')`, `info.version` from `readPackageVersion()`, tags (`app`, `health`, `auth`, `user`), and cookie `securitySchemes` (`accessToken`, `refreshToken`)
- [x] `applyCorrelationHeaders()` adds optional `x-request-id` and `x-correlation-id` request header parameters (idempotently) and response headers on every documented status
- [x] Unit test `reads version from package.json` passes
- [x] Unit test `adds correlation request and response headers without duplication` passes
- [x] Quick gate passes: `yarn test --runInBand`

**Tests**: unit
**Gate**: quick

**Commit**: `feat(swagger): extract buildSwaggerDocument helper`

---

### T8: Create health probe response DTOs

**What**: Create explicit OpenAPI DTO classes for liveness, readiness (`200`), and readiness error (`503`) responses.
**Where**: `src/health/dto/health-response.dto.ts`
**Depends on**: T7
**Reuses**: `src/health/health.service.ts` response interfaces
**Requirement**: SWAG-04, SWAG-12

**Done when**:

- [x] Exports `HealthLivenessDto`, `HealthDatabaseCheckUpDto`, `HealthReadinessDto`, `HealthDatabaseCheckDownDto`, and `HealthReadinessErrorDto`
- [x] Field types, enums (`'ok'`, `'error'`, `'up'`, `'down'`), and `timestamp` (`format: 'date-time'`) match `HealthService` verbatim
- [x] Build gate passes: `yarn build && yarn typecheck && yarn lint:check`

**Tests**: none
**Gate**: build

**Commit**: `feat(health): add OpenAPI response DTOs for health probes`

---

### T9: Create explicit auth response DTOs

**What**: Create OpenAPI response DTO classes for `whoIAm`, `forgotPassword`, `deleteOTP`, and `changePassword`.
**Where**: `src/auth/dto/response-auth.dto.ts`
**Depends on**: T8
**Reuses**: `userRole` from `src/user/dto/create-user.dto.ts`
**Requirement**: SWAG-12

**Done when**:

- [x] Exports `ResponseWhoIAmDataDto`, `ResponseWhoIAmDto`, `ResponseForgotPasswordDto`, and `ResponseStatusDto`
- [x] `ResponseWhoIAmDataDto` uses `format: 'uuid'` for `id` and `enum: userRole` for `role`
- [x] `ResponseForgotPasswordDto` documents `statusCode: 202` and exact generic message string
- [x] `ResponseStatusDto` documents `statusCode: 200`
- [x] Build gate passes: `yarn build && yarn typecheck && yarn lint:check`

**Tests**: none
**Gate**: build

**Commit**: `feat(auth): add explicit OpenAPI response DTOs`

---

### T10: Align `SignInAuthDto` with Zod constraints

**What**: Add `minLength`/`maxLength` metadata matching `signInAuthSchema` (`username`: 4–50, `password`: 1–24).
**Where**: `src/auth/dto/sign-in-auth.dto.ts`
**Depends on**: T9
**Reuses**: `src/auth/auth.controller.ts` `signInAuthSchema`
**Requirement**: SWAG-11

**Done when**:

- [x] `username` declares `minLength: 4`, `maxLength: 50`, `required: true`
- [x] `password` declares `minLength: 1`, `maxLength: 24`, `required: true`
- [x] Build gate passes: `yarn build && yarn typecheck && yarn lint:check`

**Tests**: none
**Gate**: build

**Commit**: `fix(auth): align SignInAuthDto OpenAPI constraints with Zod`

---

### T11: Align `ForgotPasswordAuthDto` with Zod constraints and wording

**What**: Fix the misleading `"property to update"` wording and add `minLength: 4`/`maxLength: 50` plus email format note when `property` is `'email'`.
**Where**: `src/auth/dto/forgot-password-auth.dto.ts`
**Depends on**: T10
**Reuses**: `src/auth/auth.service.ts` `isValidForgotPasswordDto`
**Requirement**: SWAG-11

**Done when**:

- [x] `property` describes lookup field (`'username'` or `'email'`) rather than update
- [x] `value` declares `minLength: 4`, `maxLength: 50` and documents email format requirement when `property` is `'email'`
- [x] Build gate passes: `yarn build && yarn typecheck && yarn lint:check`

**Tests**: none
**Gate**: build

**Commit**: `fix(auth): align ForgotPasswordAuthDto OpenAPI schema with Zod`

---

### T12: Align `ChangePasswordAuthDto` with Zod constraints and wording

**What**: Clarify that `password` accepts either current password or active OTP (`8–24` chars) and `newPassword` requires `8–24` chars.
**Where**: `src/auth/dto/change-password-auth.dto.ts`
**Depends on**: T11
**Reuses**: `src/auth/auth.controller.ts` `changePasswordDtoSchema`
**Requirement**: SWAG-11

**Done when**:

- [x] `password` describes current password or active OTP with `minLength: 8`, `maxLength: 24`
- [x] `newPassword` declares `minLength: 8`, `maxLength: 24`
- [x] Build gate passes: `yarn build && yarn typecheck && yarn lint:check`

**Tests**: none
**Gate**: build

**Commit**: `fix(auth): align ChangePasswordAuthDto OpenAPI constraints with Zod`

---

### T13: Align `CreateUserDto` with Zod constraints and `userRole` enum

**What**: Make `username` optional+nullable (3–50), `role` optional enum `['user', 'admin']` (default `'user'`), `name` 3–100, `password` 8–24, and `email` format `'email'`.
**Where**: `src/user/dto/create-user.dto.ts`
**Depends on**: T12
**Reuses**: `userRole` enum in `src/user/dto/create-user.dto.ts`
**Requirement**: SWAG-09

**Done when**:

- [x] `username` uses `@ApiPropertyOptional({ nullable: true, minLength: 3, maxLength: 50 })` and is optional in TS type (`readonly username?: string | null`)
- [x] `name` declares `minLength: 3`, `maxLength: 100`
- [x] `password` declares `minLength: 8`, `maxLength: 24`
- [x] `email` declares `format: 'email'`
- [x] `role` uses `@ApiPropertyOptional({ enum: userRole, default: userRole.USER, example: userRole.USER })` (no `'Admin|User'`) and is optional in TS type (`readonly role?: userRole`)
- [x] Build gate passes: `yarn build && yarn typecheck && yarn lint:check`

**Tests**: none
**Gate**: build

**Commit**: `fix(user): align CreateUserDto OpenAPI schema with Zod`

---

### T14: Align `PatchUserDto` with per-property Zod rules

**What**: Document per-property validation rules (`name` 3–100, `email` valid email 3–50, `role` enum `'user'|'admin'` admin-only) on `PatchUserDto`.
**Where**: `src/user/dto/patch-user.dto.ts`
**Depends on**: T13
**Reuses**: `src/user/user.service.ts` `isValidePathUserDto`
**Requirement**: SWAG-11

**Done when**:

- [x] `property` describes allowed fields and notes `role` is restricted to admins (`AD-002`)
- [x] `value` declares `minLength: 3`, `maxLength: 100` and documents per-property constraints (`name`: 3–100; `email`: email format, 3–50; `role`: `'user'` or `'admin'`)
- [x] Build gate passes: `yarn build && yarn typecheck && yarn lint:check`

**Tests**: none
**Gate**: build

**Commit**: `fix(user): align PatchUserDto OpenAPI rules with Zod`

---

### T15: Add `userRole` enum to `UserDto`

**What**: Annotate `UserDto.role` with `enum: userRole` so `/api-json` exposes `['admin', 'user']`.
**Where**: `src/user/dto/response-get-by-id-user.dto.ts`
**Depends on**: T14
**Reuses**: `userRole` from `src/user/dto/create-user.dto.ts`
**Requirement**: SWAG-10

**Done when**:

- [x] `UserDto.role` declares `enum: userRole` (`['admin', 'user']`) and `example: userRole.ADMIN`
- [x] Build gate passes: `yarn build && yarn typecheck && yarn lint:check`

**Tests**: none
**Gate**: build

**Commit**: `fix(user): add role enum metadata to UserDto`

---

### T16: Fix `ResponseUserDto` example wording

**What**: Replace the generic `'Something worked'` example on `ResponseUserDto.message` with `'User updated'`.
**Where**: `src/user/dto/response-user.dto.ts`
**Depends on**: T15
**Reuses**: `src/user/dto/response-user.dto.ts`
**Requirement**: SWAG-13

**Done when**:

- [x] `ResponseUserDto.message` uses example `'User updated'`
- [x] Build gate passes: `yarn build && yarn typecheck && yarn lint:check`

**Tests**: none
**Gate**: build

**Commit**: `fix(user): update ResponseUserDto message example`

---

### T17: Wire `buildSwaggerDocument()` into `src/main.ts`

**What**: Replace inline `DocumentBuilder` setup in `src/main.ts` with `buildSwaggerDocument(app, configService)`.
**Where**: `src/main.ts`
**Depends on**: T16
**Reuses**: `src/config/swagger.ts` (`buildSwaggerDocument`)
**Requirement**: SWAG-14

**Done when**:

- [x] `src/main.ts` calls `SwaggerModule.setup('api', app, buildSwaggerDocument(app, configService))`
- [x] Inline `DocumentBuilder` import and `'NestJS API'` string are removed
- [x] Build gate passes: `yarn build && yarn typecheck && yarn lint:check`

**Tests**: none
**Gate**: build

**Commit**: `refactor(main): use buildSwaggerDocument helper for Swagger setup`

---

### T18: Mount Swagger in `createTestApp()` and bootstrap `test/openapi.e2e-spec.ts`

**What**: Mount `buildSwaggerDocument(app, configService)` inside `createTestApp()` and create `test/openapi.e2e-spec.ts` verifying metadata (`title`, `version`), cookie `securitySchemes` (`accessToken`, `refreshToken`), and global `x-request-id`/`x-correlation-id` headers across all 14 routes.
**Where**: `test/support/database.ts` (tests: `test/openapi.e2e-spec.ts`)
**Depends on**: T17
**Reuses**: `src/config/swagger.ts` (`buildSwaggerDocument`)
**Requirement**: SWAG-01, SWAG-06, SWAG-14, SWAG-16

**Done when**:

- [x] `createTestApp()` calls `SwaggerModule.setup('api', app, buildSwaggerDocument(app, configService))`
- [x] `test/openapi.e2e-spec.ts` fetches `GET /api-json` via `app.inject()`
- [x] Passes test `defines accessToken and refreshToken cookie security schemes`
- [x] Passes test `sets info.title to SERVICE_NAME and info.version to package.json version`
- [x] Passes test `documents x-request-id and x-correlation-id request and response headers globally`
- [x] Full gate passes: `yarn test --runInBand && yarn test:e2e --runInBand`

**Tests**: e2e
**Gate**: full

**Commit**: `test(openapi): mount Swagger in test app and add base contract tests`

---

### T19: Annotate `AppController` and assert `GET /` contract

**What**: Add `@ApiTags('app')`, `@ApiOperation`, `@ApiResponse(200)`, and `@ApiRateLimited()` on `AppController`, and add contract assertions for `GET /` in `test/openapi.e2e-spec.ts`.
**Where**: `src/app.controller.ts` (tests: `test/openapi.e2e-spec.ts`)
**Depends on**: T18
**Reuses**: `src/common/swagger/api-rate-limited.decorator.ts`
**Requirement**: SWAG-06, SWAG-14, SWAG-16

**Done when**:

- [x] `GET /` declares tag `app`, non-empty `summary`, `200` string response, and `429` with `Retry-After`
- [x] Passes test `documents GET / with app tag, summary, and 429 Retry-After`
- [x] Full gate passes: `yarn test --runInBand && yarn test:e2e --runInBand`

**Tests**: e2e
**Gate**: full

**Commit**: `docs(app): annotate root route for OpenAPI accuracy`

---

### T20: Annotate `HealthController` and assert `/health` contract

**What**: Add `@ApiTags('health')`, summaries, `HealthLivenessDto`, `HealthReadinessDto`, and `503` `HealthReadinessErrorDto` on `HealthController` (no `429`/`Retry-After`), and assert both routes in `test/openapi.e2e-spec.ts`.
**Where**: `src/health/health.controller.ts` (tests: `test/openapi.e2e-spec.ts`)
**Depends on**: T19
**Reuses**: `src/health/dto/health-response.dto.ts`
**Requirement**: SWAG-04, SWAG-06, SWAG-12, SWAG-16

**Done when**:

- [x] `GET /health` has tag `health`, non-empty `summary`, `200` `HealthLivenessDto`, and no `429`
- [x] `GET /health/ready` has tag `health`, non-empty `summary`, `200` `HealthReadinessDto`, `503` `HealthReadinessErrorDto`, and no `429`
- [x] Passes test `documents health probes with health tag, summaries, 503 schema, and no 429`
- [x] Full gate passes: `yarn test --runInBand && yarn test:e2e --runInBand`

**Tests**: e2e
**Gate**: full

**Commit**: `docs(health): annotate health probes with schemas and 503 response`

---

### T21: Annotate `AuthController` and assert all 7 `/auth/*` routes

**What**: Update `AuthController` decorators for cookie auth (`accessToken` vs `refreshToken` on `refreshToken`, public on `login`/`forgotPassword`), `@HttpCode(HttpStatus.OK)` on `deleteOTP`/`changePassword` (removing `201`), `Set-Cookie` headers (`login`, `refreshToken`, `logout`), explicit response DTOs, `ErrorCommonDto` errors (`401`/`403`/`404`/`422`/`500`), `@ApiRateLimited()`, summaries, and `'No token provided'` typo fix; add assertions in `test/openapi.e2e-spec.ts`.
**Where**: `src/auth/auth.controller.ts` (tests: `test/openapi.e2e-spec.ts`)
**Depends on**: T20
**Reuses**: `src/auth/dto/response-auth.dto.ts`, `src/common/swagger/api-rate-limited.decorator.ts`, `src/common/dto/error-common.dto.ts`
**Requirement**: SWAG-02, SWAG-03, SWAG-05, SWAG-06, SWAG-12, SWAG-13, SWAG-14, SWAG-16

**Done when**:

- [x] `logout`, `whoIAm`, `deleteOTP`, `changePassword` require `accessToken`; `refreshToken` requires `refreshToken`; `login` and `forgotPassword` have no `security`
- [x] `deleteOTP` and `changePassword` declare `@HttpCode(HttpStatus.OK)` and emit `200` (no `201`)
- [x] `login`, `forgotPassword`, `changePassword` declare `422` (`ErrorCommonDto`, Zod validation error); `changePassword` declares `401`, `403`, `404`
- [x] All 7 routes declare `@ApiRateLimited()`, non-empty `summary`, `500` `ErrorCommonDto`, explicit response DTOs, `Set-Cookie` headers on `login`/`refreshToken`/`logout`, and `'No token provided'`
- [x] Passes test `documents all /auth routes with accurate security, status codes, headers, and schemas`
- [x] Full gate passes: `yarn test --runInBand && yarn test:e2e --runInBand`

**Tests**: e2e
**Gate**: full

**Commit**: `docs(auth): align all auth OpenAPI decorators with runtime contract`

---

### T22: Annotate `UserController` and assert `/user/*` routes, DTO schemas, and global invariants

**What**: Update `UserController` with `@ApiCookieAuth('accessToken')`, class-level `401`/`403`/`422`/`500` (`ErrorCommonDto`) + `@ApiRateLimited()`, method-level `404` (omitted on `POST /user`) and `409` (omitted on `GET /user/:id`), soft-delete description on `DELETE /user/:id`, and Zod `422` wording; add assertions in `test/openapi.e2e-spec.ts` for `/user/*` routes, DTO schemas/bounds/enums, and tags/summaries on all 14 routes.
**Where**: `src/user/user.controller.ts` (tests: `test/openapi.e2e-spec.ts`)
**Depends on**: T21
**Reuses**: `src/common/swagger/api-rate-limited.decorator.ts`, `src/common/dto/error-common.dto.ts`
**Requirement**: SWAG-02, SWAG-05, SWAG-06, SWAG-09, SWAG-10, SWAG-11, SWAG-13, SWAG-14, SWAG-16

**Done when**:

- [x] All 4 `/user/*` routes require `accessToken`, declare `401`/`403`/`422`/`429` (`Retry-After`)/`500` with `ErrorCommonDto`
- [x] `POST /user` omits `404`; `GET /user/:id` omits `409`; `PATCH /user/:id` and `DELETE /user/:id` declare both `404` and `409`
- [x] `DELETE /user/:id` describes soft-delete (`isActive: false`); `422` describes Zod validation error (not `'User not found'`)
- [x] Passes test `documents all /user routes with 403, accurate 404/409/422, soft-delete, and 429 Retry-After`
- [x] Passes test `aligns CreateUserDto, UserDto, and auth/user request DTO schemas with Zod`
- [x] Passes test `assigns at least one tag and non-empty summary to all 14 routes`
- [x] Full gate passes: `yarn test --runInBand && yarn test:e2e --runInBand`

**Tests**: e2e
**Gate**: full

**Commit**: `docs(user): align user OpenAPI decorators and complete contract e2e suite`

---

### T23: Mark M6 done in `ROADMAP.md`

**What**: Update the M6 milestone row state in `ROADMAP.md` from `planned` to `done`.
**Where**: `ROADMAP.md`
**Depends on**: T22
**Reuses**: `ROADMAP.md`
**Requirement**: SWAG-16

**Done when**:

- [x] `ROADMAP.md` lists `**M6 — Swagger/OpenAPI accuracy**` with state `done`
- [x] Build gate passes: `yarn build && yarn typecheck && yarn lint:check`

**Tests**: none
**Gate**: build

**Commit**: `docs(roadmap): mark M6 swagger accuracy milestone done`

---

## Checks

**C1** - `GET /api-json` defines cookie `securitySchemes` for `accessToken` and `refreshToken` in `cookie` (SWAG-01, AC 1)
Proof: run e2e | ✓ defines accessToken and refreshToken cookie security schemes

**C2** - `AuthGuard` routes (`logout`, `whoIAm`, `deleteOTP`, `changePassword`, `/user/*`) require `accessToken`, `POST /auth/refreshToken` requires `refreshToken`, and public auth routes have no `security` (SWAG-02, AC 2)
Proof: run e2e | ✓ documents all /auth routes with accurate security, status codes, headers, and schemas

**C3** - `POST /auth/deleteOTP` and `POST /auth/changePassword` declare HTTP `200` and omit `201` (SWAG-03, AC 3)
Proof: run e2e | ✓ documents all /auth routes with accurate security, status codes, headers, and schemas

**C4** - `GET /health/ready` declares HTTP `503` readiness error schema, and both `/health` routes carry tag `health` and summaries without `429` (SWAG-04, AC 4)
Proof: run e2e | ✓ documents health probes with health tag, summaries, 503 schema, and no 429

**C5** - All `/user/*` routes declare `403`; `POST /user` omits `404`; `GET /user/:id` omits `409`; Zod-validated routes declare `422` (SWAG-05, AC 5)
Proof: run e2e | ✓ documents all /user routes with 403, accurate 404/409/422, soft-delete, and 429 Retry-After

**C6** - Rate-limited routes (including `GET /`) declare `429` + `Retry-After` and every route documents `x-request-id` and `x-correlation-id` headers (SWAG-06, AC 6)
Proof: run e2e | ✓ documents x-request-id and x-correlation-id request and response headers globally

**C7** - Invalid login returns `401` `{ statusCode: 401, error: 'Unauthorized', message: 'Invalid credentials' }` (SWAG-07, AC 1)
Proof: run e2e | ✓ returns 401 Invalid credentials for an unknown username

**C8** - Expired OTP on `changePassword` returns `401` `{ statusCode: 401, error: 'Unauthorized', message: 'Invalid credentials' }` (SWAG-07, AC 1)
Proof: run e2e | ✓ rejects an expired OTP on changePassword with 401 and keeps password unchanged

**C9** - `RateLimitGuard` rejects with `429` `{ statusCode: 429, error: 'Too Many Requests', message: 'Too many requests' }` and `Retry-After` on login, forgotPassword, and global limits (SWAG-08, AC 2)
Proof: run e2e | ✓ returns 429 with Retry-After after exceeding login limit

**C10** - `RateLimitGuard` unit tests verify `429` body on global and scoped handlers (SWAG-08, AC 2)
Proof: run unit | ✓ enforces scoped rate limit for @RateLimit() handlers

**C11** - `CreateUserDto` marks `username` optional/nullable (3–50), `role` optional enum `['user', 'admin']` (default `'user'`), `name` 3–100, `password` 8–24, and `email` format `'email'` (SWAG-09, AC 1)
Proof: run e2e | ✓ aligns CreateUserDto, UserDto, and auth/user request DTO schemas with Zod

**C12** - `UserDto` declares `role` enum `['user', 'admin']` (SWAG-10, AC 2)
Proof: run e2e | ✓ aligns CreateUserDto, UserDto, and auth/user request DTO schemas with Zod

**C13** - `SignInAuthDto`, `ForgotPasswordAuthDto`, `ChangePasswordAuthDto`, and `PatchUserDto` match Zod constraints and wording (SWAG-11, AC 3)
Proof: run e2e | ✓ aligns CreateUserDto, UserDto, and auth/user request DTO schemas with Zod

**C14** - Explicit response DTOs exist for `whoIAm`, `forgotPassword`, `deleteOTP`, `changePassword`, `/health`, `/health/ready`, with `Set-Cookie` on `login`/`refreshToken`/`logout` and `ErrorCommonDto` on errors (SWAG-12, AC 4)
Proof: run e2e | ✓ documents all /auth routes with accurate security, status codes, headers, and schemas

**C15** - `DELETE /user/:id` describes soft-delete (`isActive: false`), `422` describes Zod validation error, and `'No token provide'` is fixed to `'No token provided'` (SWAG-13, AC 5)
Proof: run e2e | ✓ documents all /user routes with 403, accurate 404/409/422, soft-delete, and 429 Retry-After

**C16** - `buildSwaggerDocument(app, configService)` sets `info.title` to `SERVICE_NAME` and `info.version` to `package.json`'s `version` (SWAG-14, AC 1)
Proof: run e2e | ✓ sets info.title to SERVICE_NAME and info.version to package.json version

**C17** - Pure Swagger helper reads `version` from `package.json` and adds correlation headers without duplication (SWAG-14, AC 1)
Proof: run unit | ✓ adds correlation request and response headers without duplication

**C18** - Dead DTOs (`response-login-forbidden-auth.dto.ts`, `update-user.dto.ts`) and dead `UserService.update()` stub are removed with zero references (SWAG-15, AC 2)
Proof: `test ! -e src/auth/dto/response-login-forbidden-auth.dto.ts && test ! -e src/user/dto/update-user.dto.ts && ! grep -rn "ResponseLoginForbiddenAuthDto\|UpdateUserDto\|response-login-forbidden-auth\|update-user\.dto" src test`

**C19** - Every route (all 14, including `GET /`) has at least one tag and a non-empty `summary` (SWAG-14, AC 1; SWAG-16, AC 3)
Proof: run e2e | ✓ assigns at least one tag and non-empty summary to all 14 routes

**C20** - `GET /` declares `app` tag, summary, and `429` + `Retry-After` (SWAG-06, AC 6; SWAG-16, AC 3)
Proof: run e2e | ✓ documents GET / with app tag, summary, and 429 Retry-After

---

## Handoff

The feature's live state, written as it happens - a compaction gives no warning.

**Settled mid-build:** none
**Dispatched:** M6 Batch Worker 1 (Phases 1–2: T1–T9) — returned (T1–T9 complete); M6 Batch Worker 2 (Phase 3: T10–T16) — returned (T10–T16 complete); M6 Batch Worker 3 (Phase 4: T17–T23) — returned (T17–T23 complete)
**Walked:** none

---

## Phase Execution Map

```
Phase 1 → Phase 2 → Phase 3 → Phase 4

Phase 1:  T1 → T2 → T3 → T4 → T5
Phase 2:  T5 → T6 → T7 → T8 → T9
Phase 3:  T9 → T10 → T11 → T12 → T13 → T14 → T15 → T16
Phase 4:  T16 → T17 → T18 → T19 → T20 → T21 → T22 → T23
```

Execution is strictly sequential within and across phases. Per `AD-012`, the orchestrator dispatches one batch sub-agent per consecutive whole phase(s) packed near the ~7-task budget, followed by `check_proofs.py` and an independent Verifier (`author != verifier`).

---

## Task Granularity Check

| Task | Scope | Status |
| --- | --- | --- |
| T1: Extend `ErrorCodes` enum | 1 file (`error-common.dto.ts`) | ✅ Granular |
| T2: `RateLimitGuard` `429` error field + tests | 1 guard + co-located tests | ✅ Granular |
| T3: `INVALID_CREDENTIALS_BODY` `401` error field + test | 1 constant + e2e test | ✅ Granular |
| T4: Delete `response-login-forbidden-auth.dto.ts` | 1 dead file | ✅ Granular |
| T5: Delete `update-user.dto.ts` + `UserService.update()` | 1 dead file + 1 stub | ✅ Granular |
| T6: `@ApiRateLimited()` decorator | 1 file | ✅ Granular |
| T7: `buildSwaggerDocument()` + unit tests | 1 module + co-located spec | ✅ Granular |
| T8: Health response DTOs | 1 file | ✅ Granular |
| T9: Auth response DTOs | 1 file | ✅ Granular |
| T10–T16: Request/response DTO alignment | 1 DTO file each | ✅ Granular |
| T17: Wire `main.ts` | 1 file | ✅ Granular |
| T18: Test app Swagger mount + base `openapi.e2e-spec.ts` | 1 helper + new spec | ✅ Granular |
| T19–T22: Controller annotations + contract tests | 1 controller + spec each | ✅ Granular |
| T23: Update `ROADMAP.md` | 1 line | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Task | Depends On (task body) | Diagram Shows | Status |
| --- | --- | --- | --- |
| T1 | None | Phase 1 start | ✅ Match |
| T2 | T1 | T1 → T2 | ✅ Match |
| T3 | T2 | T2 → T3 | ✅ Match |
| T4 | T3 | T3 → T4 | ✅ Match |
| T5 | T4 | T4 → T5 | ✅ Match |
| T6 | T5 | Phase 1 → Phase 2 (T6) | ✅ Match |
| T7 | T6 | T6 → T7 | ✅ Match |
| T8 | T7 | T7 → T8 | ✅ Match |
| T9 | T8 | T8 → T9 | ✅ Match |
| T10 | T9 | Phase 2 → Phase 3 (T10) | ✅ Match |
| T11 | T10 | T10 → T11 | ✅ Match |
| T12 | T11 | T11 → T12 | ✅ Match |
| T13 | T12 | T12 → T13 | ✅ Match |
| T14 | T13 | T13 → T14 | ✅ Match |
| T15 | T14 | T14 → T15 | ✅ Match |
| T16 | T15 | T15 → T16 | ✅ Match |
| T17 | T16 | Phase 3 → Phase 4 (T17) | ✅ Match |
| T18 | T17 | T17 → T18 | ✅ Match |
| T19 | T18 | T18 → T19 | ✅ Match |
| T20 | T19 | T19 → T20 | ✅ Match |
| T21 | T20 | T20 → T21 | ✅ Match |
| T22 | T21 | T21 → T22 | ✅ Match |
| T23 | T22 | T22 → T23 | ✅ Match |

---

## Test Co-location Validation

| Task | Code Layer Created/Modified | Matrix Requires | Task Says | Status |
| --- | --- | --- | --- | --- |
| T1 | DTO enum | none (build gate) | none | ✅ OK |
| T2 | Guard / rate limiting | unit + e2e | e2e (includes unit + e2e) | ✅ OK |
| T3 | Controller / auth HTTP error body | e2e | e2e | ✅ OK |
| T4 | Dead DTO removal | none (build gate) | none | ✅ OK |
| T5 | Service (`UserService`) + dead DTO removal | unit | unit | ✅ OK |
| T6 | Swagger decorator | none (build gate) | none | ✅ OK |
| T7 | Swagger pure helpers | unit | unit | ✅ OK |
| T8 | Response DTOs | none (build gate) | none | ✅ OK |
| T9 | Response DTOs | none (build gate) | none | ✅ OK |
| T10–T16 | Request/response DTOs | none (build gate) | none | ✅ OK |
| T17 | Bootstrap wiring (`main.ts`) | none (build gate) | none | ✅ OK |
| T18 | Test helper + OpenAPI e2e spec | e2e | e2e | ✅ OK |
| T19 | Controller (`AppController`) | e2e | e2e | ✅ OK |
| T20 | Controller (`HealthController`) | e2e | e2e | ✅ OK |
| T21 | Controller (`AuthController`) | e2e | e2e | ✅ OK |
| T22 | Controller (`UserController`) | e2e | e2e | ✅ OK |
| T23 | Docs (`ROADMAP.md`) | none (build gate) | none | ✅ OK |
