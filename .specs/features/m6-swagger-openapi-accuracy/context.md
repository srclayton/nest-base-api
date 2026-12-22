# m6-swagger-openapi-accuracy Context

**Gathered:** 2026-12-22
**Spec:** `.specs/features/m6-swagger-openapi-accuracy/spec.md`
**Status:** Ready for spec approval

---

## Feature Boundary

Align the live Swagger/OpenAPI document (`/api-json` and `/api`) with the actual NestJS + Fastify implementation across all 14 routes, standardize `401`/`429` runtime error payloads to `ErrorCommonDto`, remove dead DTOs (`response-login-forbidden-auth.dto.ts` and `update-user.dto.ts` + its unused stub in `UserService`), extract `buildSwaggerDocument()`, and add an automated OpenAPI contract e2e test (`test/openapi.e2e-spec.ts`).

Out of scope: adding new API endpoints, pagination/filtering, modifying auth/RBAC/rate-limit business logic beyond adding the `error` field on `401`/`429`, changing `user.service.ts` `findAll()`, or changing `POST`/`GET`/`PATCH`/`DELETE` routes.

---

## Implementation Decisions

### Uniform error response shape

- Standardize runtime `401` (`INVALID_CREDENTIALS_BODY` in `AuthController`) and `429` (`RateLimitGuard`) payloads to include the `error` field matching `ErrorCommonDto`:
  - `401`: `{ statusCode: 401, error: "Unauthorized", message: "Invalid credentials" }`
  - `429`: `{ statusCode: 429, error: "Too Many Requests", message: "Too many requests" }`
- Existing e2e tests asserting the old `{ statusCode, message }` shape (`test/auth.e2e-spec.ts`, `test/rate-limit.e2e-spec.ts`) are updated accordingly.
- User chose: `Padronizar em runtime os erros 401/429 para incluir o campo error ({ statusCode, error, message })`.

### Dead DTO cleanup

- Delete `src/auth/dto/response-login-forbidden-auth.dto.ts` (stale `403` example, superseded by `AD-004`).
- Delete `src/user/dto/update-user.dto.ts` (unused in any route) and remove its sole reference (the dead `update(id: number, updateUserDto: UpdateUserDto)` stub and import) in `src/user/user.service.ts`.
- User chose: `(Recommended) Remover apenas os DTOs mortos (response-login-forbidden-auth.dto.ts e update-user.dto.ts), mantendo serviços intactos`. (Refined with code check: `UserService.update` stub must be removed alongside `update-user.dto.ts` so TypeScript compiles.)

### Swagger metadata and contract test

- Extract a shared `buildSwaggerDocument(app, configService)` helper used by both `src/main.ts` and `test/openapi.e2e-spec.ts`.
- Set OpenAPI `info.title` from `SERVICE_NAME` (via `ConfigService`) and `info.version` from `package.json`.
- User chose: `(Recommended) Usar SERVICE_NAME como título do OpenAPI + version do package.json, e expor buildSwaggerDocument() reutilizado por main.ts e pelo teste e2e test/openapi.e2e-spec.ts`.

### Agent's Discretion

- Cookie security scheme names: `accessToken` (for cookie-auth routes) and `refreshToken` (for `POST /auth/refreshToken`).
- Exact wording of operation summaries and descriptions, ensuring accuracy (`soft-delete`, Zod `422`, `forgotPassword`, `changePassword`, typo fix `'No token provided'`).
- Exact naming of new response DTO classes (`HealthLivenessDto`, `HealthReadinessDto`, `HealthReadinessErrorDto`, `ResponseWhoIAmDto`, `ResponseForgotPasswordDto`, `ResponseStatusDto`).

---

## Specific References

- Live OpenAPI audit of `GET /api-json` (14 routes, 11 schemas) from 2026-12-22.
- `ROADMAP.md` **M6 — Swagger/OpenAPI accuracy**.
- `.specs/STATE.md` `AD-004`, `AD-009`, `AD-011`.

---

## Deferred Ideas

- Removing `UserService.findAll()` dead stub (not referenced by any DTO cleanup).
- Migrating DTO validation from inline Zod schemas to shared schema/DTO generator (e.g., `nestjs-zod`).
