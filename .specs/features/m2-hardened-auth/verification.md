# m2-hardened-auth verification

**Verdict**: PASS (all round 1 findings closed in b842b4c)
**Proofs**: `proofs.md` at 02ce357
**Verifier**: independent sub-agent (author != verifier)

## Checks

| Check | Test | Holds |
| --- | --- | --- |
| C1 | `test/auth.e2e-spec.ts` `returns 401 Invalid credentials for an unknown username` | yes |
| C2 | `test/auth.e2e-spec.ts` `leaves lastLoginAt unchanged on a failed login` | yes |
| C3 | `test/auth.e2e-spec.ts` `returns 401 Invalid credentials for an inactive user without updating lastLoginAt` | yes |
| C4 | `test/auth.e2e-spec.ts` `returns generic 202 without IDs for an existing active user` | yes |
| C5 | `test/auth.e2e-spec.ts` `returns generic 202 without creating OTP or sending email for a missing user` | yes |
| C6 | `test/auth.e2e-spec.ts` `returns generic 202 when sending the OTP email fails` | yes |
| C7 | `test/auth.e2e-spec.ts` `persists OTP expiresAt using OTP_TTL_MINUTES` | yes |
| C8 | `test/migrations.e2e-spec.ts` `creates the user and one_time_password tables on an empty database` | yes |
| C9 | `test/auth.e2e-spec.ts` `rejects an expired OTP on login with 401` | yes |
| C10 | `test/auth.e2e-spec.ts` `rejects an expired OTP on changePassword with 401 and keeps password unchanged` | yes |
| C11 | `test/auth.e2e-spec.ts` `logs in with valid OTP, keeps it active, and deletes it on changePassword` | yes |
| C12 | `test/rate-limit.e2e-spec.ts` `returns 429 with Retry-After after exceeding login limit` | yes - closed in b842b4c (asserts `/^[1-9]\d*$/`, `>= 1`, `<= LOGIN_RATE_LIMIT_WINDOW_SECONDS`) |
| C13 | `test/rate-limit.e2e-spec.ts` `returns 429 with Retry-After after exceeding forgotPassword limit` | yes - closed in b842b4c (asserts `/^[1-9]\d*$/`, `>= 1`, `<= FORGOT_PASSWORD_RATE_LIMIT_WINDOW_SECONDS`) |
| C14 | `test/rate-limit.e2e-spec.ts` `keeps accepting requests from a different IP while one IP is throttled` | yes |
| C15 | `test/rate-limit.e2e-spec.ts` `allows login requests within the configured window without 429` | yes |
| C16 | `test/rate-limit.e2e-spec.ts` `returns 429 with Retry-After after exceeding global limit` | yes - closed in b842b4c (asserts `/^[1-9]\d*$/`, `>= 1`, `<= RATE_LIMIT_GLOBAL_WINDOW_SECONDS`) |
| C17 | `src/config/env.spec.ts` `throws listing missing keys without exposing values` | yes |
| C18 | `src/config/env.spec.ts` `throws naming non-positive integer keys` | yes |
| C19 | `src/config/env.spec.ts` `parses a complete valid environment` | yes |

## Findings

| Finding | Evidence | Fix | Closed |
| --- | --- | --- | --- |
| C12, C13, and C16 assert `Retry-After >= 1` without checking integer format or upper bound against the configured window, so milliseconds (e.g. `60000`) or floats (e.g. `59.4`) would pass despite `spec.md:45` specifying integer seconds remaining in window | `test/rate-limit.e2e-spec.ts:63-64`, `test/rate-limit.e2e-spec.ts:89-90`, `test/rate-limit.e2e-spec.ts:140-141` | Read each scope's `*_WINDOW_SECONDS` config value and assert raw header matches `/^[1-9]\d*$/` (or `Number.isInteger(retryAfter)`), `retryAfter >= 1`, and `retryAfter <= windowSeconds` | b842b4c (C12, C13, C16) |
| Untested `spec.md` edge cases touched by the diff: `forgotPassword` for an inactive user (`isActive: false`) and replacing an existing active/expired OTP via `deactivateActiveTemporaryPasswords` have zero unit or e2e test coverage | `spec.md:127,130`; `src/auth/auth.controller.ts:175-182`; `src/auth/auth.service.ts:165-170` (no test calls `deactivateActiveTemporaryPasswords` or tests `forgotPassword` with `isActive: false`) | Add e2e tests in `test/auth.e2e-spec.ts` for (1) `forgotPassword` with an inactive user returning generic `202` with 0 OTPs and 0 emails, and (2) calling `forgotPassword` again for a user with an existing active or expired OTP asserting the previous row is deactivated (`isActive: false`, `deletedAt` set) and a new active OTP with fresh `expiresAt` is created | b842b4c (`test/auth.e2e-spec.ts`) |
| `validateEnv` accepts integers above `Number.MAX_SAFE_INTEGER`, silently losing precision and causing `AuthService.createTemporaryPassword` to compute `Invalid Date` for `expiresAt` (probed: `OTP_TTL_MINUTES: '9007199254740993'` parsed to `9007199254740992` and produced `expiresAt: Invalid Date`) | `src/config/env.ts:5-14`; `src/auth/auth.service.ts:130-131` | Enforce `Number.isSafeInteger` (and avoid `Date` overflow) in `positiveInt()` in `src/config/env.ts`, and add a boundary test in `src/config/env.spec.ts` | b842b4c (C18) |
| `changePassword` shifted the non-OTP "no active OTP row" failure response from `404` to `401` even though `spec.md:25` puts changing non-OTP `404`/`403` behavior out of scope, leaving an inconsistency with the `403` returned at line 258 when an active non-expired OTP exists with a wrong password | `src/auth/auth.controller.ts:249-258`; `spec.md:25` | Either distinguish "no active OTP" (`404`) from "expired active OTP" (`401`) in `findTemporaryPassword`/`changePassword` to preserve Out of Scope, or update the spec decision if `401` for both is intended | b842b4c (C10, `changePassword` 404 test) |
