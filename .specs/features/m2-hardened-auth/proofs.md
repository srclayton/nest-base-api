# m2-hardened-auth proofs

**HEAD**: 02ce357
**Tree**: clean
**Shell**: /bin/sh
**Result**: 22 pass, 0 fail

| Check | Proof | Result |
| --- | --- | --- |
| C1 | `run e2e / ✓ returns 401 Invalid credentials for an unknown username` | pass |
| C2 | `run e2e / ✓ leaves lastLoginAt unchanged on a failed login` | pass |
| C3 | `run e2e / ✓ returns 401 Invalid credentials for an inactive user without updating lastLoginAt` | pass |
| C4 | `run e2e / ✓ returns generic 202 without IDs for an existing active user` | pass |
| C5 | `run e2e / ✓ returns generic 202 without creating OTP or sending email for a missing user` | pass |
| C6 | `run e2e / ✓ returns generic 202 when sending the OTP email fails` | pass |
| C7 | `run e2e / ✓ persists OTP expiresAt using OTP_TTL_MINUTES` | pass |
| C8 | `run e2e / ✓ creates the user and one_time_password tables on an empty database` | pass |
| C9 | `run e2e / ✓ rejects an expired OTP on login with 401` | pass |
| C10 | `run e2e / ✓ rejects an expired OTP on changePassword with 401 and keeps password unchanged` | pass |
| C11 | `run e2e / ✓ logs in with valid OTP, keeps it active, and deletes it on changePassword` | pass |
| C12 | `run e2e / ✓ returns 429 with Retry-After after exceeding login limit` | pass |
| C13 | `run e2e / ✓ returns 429 with Retry-After after exceeding forgotPassword limit` | pass |
| C14 | `run e2e / ✓ keeps accepting requests from a different IP while one IP is throttled` | pass |
| C15 | `run e2e / ✓ allows login requests within the configured window without 429` | pass |
| C16 | `run e2e / ✓ returns 429 with Retry-After after exceeding global limit` | pass |
| C17 | `run unit / ✓ throws listing missing keys without exposing values` | pass |
| C18 | `run unit / ✓ throws naming non-positive integer keys` | pass |
| C19 | `run unit / ✓ parses a complete valid environment` | pass |
| Build | `yarn build` | pass |
| Build | `yarn typecheck` | pass |
| Build | `yarn lint:check` | pass |

## Output

`Run e2e` - exit 0

```
    ✓ boots the app with synchronize disabled without altering the migrated schema (108 ms)

PASS test/rate-limit.e2e-spec.ts
  rate limiting (e2e)
    ✓ allows login requests within the configured window without 429 (16 ms)
    ✓ returns 429 with Retry-After after exceeding login limit (8 ms)
    ✓ returns 429 with Retry-After after exceeding forgotPassword limit (6 ms)
    ✓ keeps accepting requests from a different IP while one IP is throttled (11 ms)
    ✓ returns 429 with Retry-After after exceeding global limit (20 ms)

Test Suites: 5 passed, 5 total
Tests:       41 passed, 41 total
Snapshots:   0 total
Time:        10.461 s
Ran all test suites.
```

`Run unit` - exit 0

```
    ✓ throws naming non-positive integer keys (5 ms)

PASS src/user/user.policy.spec.ts
  canPatchUser
    ✓ allows an admin to patch every property of any user (1 ms)
    ✓ allows a user to patch their own name and email
    ✓ forbids a user from patching their own role
    ✓ forbids a user from patching another name or email
    ✓ forbids a user from patching another user's role

Test Suites: 8 passed, 8 total
Tests:       24 passed, 24 total
Snapshots:   0 total
Time:        2.555 s, estimated 4 s
Ran all test suites.
```
