# m6-swagger-openapi-accuracy proofs

**HEAD**: 89eb102
**Tree**: clean
**Shell**: /bin/sh
**Result**: 23 pass, 0 fail

| Check | Proof | Result |
| --- | --- | --- |
| C1 | `run e2e / ✓ defines accessToken and refreshToken cookie security schemes` | pass |
| C2 | `run e2e / ✓ documents all /auth routes with accurate security, status codes, headers, and schemas` | pass |
| C3 | `run e2e / ✓ documents all /auth routes with accurate security, status codes, headers, and schemas` | pass |
| C4 | `run e2e / ✓ documents health probes with health tag, summaries, 503 schema, and no 429` | pass |
| C5 | `run e2e / ✓ documents all /user routes with 403, accurate 404/409/422, soft-delete, and 429 Retry-After` | pass |
| C6 | `run e2e / ✓ documents x-request-id and x-correlation-id request and response headers globally` | pass |
| C7 | `run e2e / ✓ returns 401 Invalid credentials for an unknown username` | pass |
| C8 | `run e2e / ✓ rejects an expired OTP on changePassword with 401 and keeps password unchanged` | pass |
| C9 | `run e2e / ✓ returns 429 with Retry-After after exceeding login limit` | pass |
| C10 | `run unit / ✓ enforces scoped rate limit for @RateLimit() handlers` | pass |
| C11 | `run e2e / ✓ aligns CreateUserDto, UserDto, and auth/user request DTO schemas with Zod` | pass |
| C12 | `run e2e / ✓ aligns CreateUserDto, UserDto, and auth/user request DTO schemas with Zod` | pass |
| C13 | `run e2e / ✓ aligns CreateUserDto, UserDto, and auth/user request DTO schemas with Zod` | pass |
| C14 | `run e2e / ✓ documents all /auth routes with accurate security, status codes, headers, and schemas` | pass |
| C15 | `run e2e / ✓ documents all /user routes with 403, accurate 404/409/422, soft-delete, and 429 Retry-After` | pass |
| C16 | `run e2e / ✓ sets info.title to SERVICE_NAME and info.version to package.json version` | pass |
| C17 | `run unit / ✓ adds correlation request and response headers without duplication` | pass |
| C18 | `test ! -e src/auth/dto/response-login-forbidden-auth.dto.ts && test ! -e src/user/dto/update-user.dto.ts && ! ` | pass |
| C19 | `run e2e / ✓ assigns at least one tag and non-empty summary to all 14 routes` | pass |
| C20 | `run e2e / ✓ documents GET / with app tag, summary, and 429 Retry-After` | pass |
| Build | `yarn build` | pass |
| Build | `yarn typecheck` | pass |
| Build | `yarn lint:check` | pass |

## Output

`Run e2e` - exit 0

```
    ✓ defines accessToken and refreshToken cookie security schemes
    ✓ sets info.title to SERVICE_NAME and info.version to package.json version (1 ms)
    ✓ documents x-request-id and x-correlation-id request and response headers globally (21 ms)
    ✓ documents GET / with app tag, summary, and 429 Retry-After (1 ms)
    ✓ documents health probes with health tag, summaries, 503 schema, and no 429 (1 ms)
    ✓ documents all /auth routes with accurate security, status codes, headers, and schemas (4 ms)
    ✓ documents all /user routes with 403, accurate 404/409/422, soft-delete, and 429 Retry-After (2 ms)
    ✓ aligns CreateUserDto, UserDto, and auth/user request DTO schemas with Zod (1 ms)
    ✓ assigns at least one tag and non-empty summary to all 14 routes

Test Suites: 9 passed, 9 total
Tests:       68 passed, 68 total
Snapshots:   0 total
Time:        12.599 s, estimated 14 s
Ran all test suites.
```

`Run unit` - exit 0

```
    ✓ allows an admin to patch every property of any user (1 ms)
    ✓ allows a user to patch their own name and email (1 ms)
    ✓ forbids a user from patching their own role
    ✓ forbids a user from patching another name or email
    ✓ forbids a user from patching another user's role

PASS src/database/seeds/admin.seed.spec.ts
  seedAdmin
    ✓ rejects a missing environment variable without touching the database (2 ms)

Test Suites: 23 passed, 23 total
Tests:       99 passed, 99 total
Snapshots:   0 total
Time:        3.659 s, estimated 277 s
Ran all test suites.
```

`test ! -e src/auth/dto/response-login-forbidden-auth.dto.ts && test ! -e src/user/dto/update-user.dto.ts && ! ` - exit 0

```
(no output)
```
