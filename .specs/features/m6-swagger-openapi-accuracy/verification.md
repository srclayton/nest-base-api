# m6-swagger-openapi-accuracy verification

**Verdict**: PASS (all round 1 findings closed in 56ecb57)
**Proofs**: `proofs.md` at 3d4357c
**Verifier**: independent sub-agent (author != verifier)

## Checks

| Check | Test | Holds |
| --- | --- | --- |
| C1 | `test/openapi.e2e-spec.ts` `defines accessToken and refreshToken cookie security schemes` | yes |
| C2 | `test/openapi.e2e-spec.ts` `documents all /auth routes with accurate security, status codes, headers, and schemas` | yes (`/user/*` `accessToken` security is asserted in sibling test `documents all /user routes...` at line 383) |
| C3 | `test/openapi.e2e-spec.ts` `documents all /auth routes with accurate security, status codes, headers, and schemas` | yes |
| C4 | `test/openapi.e2e-spec.ts` `documents health probes with health tag, summaries, 503 schema, and no 429` | yes |
| C5 | `test/openapi.e2e-spec.ts` `documents all /user routes with 403, accurate 404/409/422, soft-delete, and 429 Retry-After` | yes (`/auth` `422` status refs are asserted in sibling `/auth` test at lines 258, 320, 354) |
| C6 | `test/openapi.e2e-spec.ts` `documents x-request-id and x-correlation-id request and response headers globally` | yes (`429` + `Retry-After` asserted in sibling `GET /`, `/auth`, and `/user` tests at lines 150–157, 226–230, 386–396) |
| C7 | `test/auth.e2e-spec.ts` `returns 401 Invalid credentials for an unknown username` | yes |
| C8 | `test/auth.e2e-spec.ts` `rejects an expired OTP on changePassword with 401 and keeps password unchanged` | yes |
| C9 | `test/rate-limit.e2e-spec.ts` `returns 429 with Retry-After after exceeding login limit` | yes (`forgotPassword` and `global` exact `429` + `Retry-After` asserted in sibling tests at lines 83–118 and 149–180) |
| C10 | `src/common/rate-limit/rate-limit.guard.spec.ts` `enforces scoped rate limit for @RateLimit() handlers` | yes (`global` unit `429` body asserted in sibling test at lines 122–162) |
| C11 | `test/openapi.e2e-spec.ts` `aligns CreateUserDto, UserDto, and auth/user request DTO schemas with Zod` | yes |
| C12 | `test/openapi.e2e-spec.ts` `aligns CreateUserDto, UserDto, and auth/user request DTO schemas with Zod` | yes |
| C13 | `test/openapi.e2e-spec.ts` `aligns CreateUserDto, UserDto, and auth/user request DTO schemas with Zod` | yes |
| C14 | `test/openapi.e2e-spec.ts` `documents all /auth routes with accurate security, status codes, headers, and schemas` | yes - closed in 56ecb57 |
| C15 | `test/openapi.e2e-spec.ts` `documents all /user routes with 403, accurate 404/409/422, soft-delete, and 429 Retry-After` | yes - closed in 56ecb57 |
| C16 | `test/openapi.e2e-spec.ts` `sets info.title to SERVICE_NAME and info.version to package.json version` | yes |
| C17 | `src/config/swagger.spec.ts` `adds correlation request and response headers without duplication` | yes - closed in 56ecb57 |
| C18 | `test ! -e src/auth/dto/response-login-forbidden-auth.dto.ts && test ! -e src/user/dto/update-user.dto.ts && ! grep ...` | yes |
| C19 | `test/openapi.e2e-spec.ts` `assigns at least one tag and non-empty summary to all 14 routes` | yes |
| C20 | `test/openapi.e2e-spec.ts` `documents GET / with app tag, summary, and 429 Retry-After` | yes |

## Findings

| Finding | Evidence | Fix | Closed |
| --- | --- | --- | --- |
| `applyCorrelationHeaders` duplicates response correlation headers when existing header name differs in case (HTTP headers are case-insensitive) | `src/config/swagger.ts:105` checks `!(headerName in headers)` instead of lowercased comparison like request params at `src/config/swagger.ts:91`; probe against `dist/config/swagger.js` with existing response header `'X-Correlation-Id'` returned `["X-Correlation-Id","x-request-id","x-correlation-id"]` | Compare `Object.keys(headers)` with `.toLowerCase()` before adding `x-request-id`/`x-correlation-id` response headers, and add a mixed-case response header test in `src/config/swagger.spec.ts` | 56ecb57 |
| C14's contract test does not assert that `POST /auth/logout` and `POST /auth/refreshToken` have empty `200` bodies | `test/openapi.e2e-spec.ts:263-294` checks `headers['Set-Cookie']` is defined, but omits checking `responses['200'].content` is `undefined` (spec P2 AC 4). Compiled `dist/` doc currently emits empty `content` (`undefined`) | Assert `expect((logout.responses?.['200'] as ResponseObject)?.content).toBeUndefined()` and the same for `refreshToken` in `test/openapi.e2e-spec.ts` | 56ecb57 |
| C15's contract test does not assert `422` Zod description wording on the 3 `/auth` Zod-validated routes | `test/openapi.e2e-spec.ts:258-261, 320-323, 354-360` assert only the `ErrorCommonDto` `$ref` on `422` for `/auth/login`, `/auth/forgotPassword`, and `/auth/changePassword`, while `/user/*` (`lines 398-400`) also asserts `/Zod/i` and not `/User not found/i`. Compiled `dist/` doc currently uses `"Zod validation error"` on all 7 routes | Assert `422` description matches `/Zod/i` and does not match `/User not found/i` on `login`, `forgotPassword`, and `changePassword` in `test/openapi.e2e-spec.ts` | 56ecb57 |

## Notes

- Compiled `dist/config/swagger.js` probe confirmed `readPackageVersion()` returns `0.0.1` (matching `package.json`), `buildSwaggerDocument()` emits all 14 routes with exact `securitySchemes` (`accessToken`, `refreshToken`), exact `security` per route, `200` (no `201`) on `deleteOTP`/`changePassword`, `503` schema and no `429` on `/health` and `/health/ready`, `429` + `Retry-After` on `GET /` and all other rate-limited routes, `POST /user` without `404`, `GET /user/{id}` without `409`, `403` on all `/user/*`, `422` with `"Zod validation error"` on all 7 Zod routes, soft-delete wording on `DELETE /user/{id}`, empty `content` on `logout`/`refreshToken`, `Set-Cookie` on `login`/`logout`/`refreshToken`, and zero occurrences of `'No token provide'` typo, `'Admin|User'`, or `'permanently remove'`.
- `UserService.findAll()` is untouched, `UserService.update()` stub and both dead DTOs are deleted with zero dangling references, and `ROADMAP.md` marks `M6` as `done`.
- `POST /auth/deleteOTP` has `@HttpCode(HttpStatus.OK)` and `res.status(HttpStatus.OK)` at `src/auth/auth.controller.ts:356,386`, though no e2e test currently invokes `POST /auth/deleteOTP` at runtime (outside the 3 findings above; `C3` verifies OpenAPI only).
