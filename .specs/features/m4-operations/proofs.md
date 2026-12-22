# m4-operations proofs

**HEAD**: 92718ad
**Tree**: clean
**Shell**: /bin/sh
**Result**: 22 pass, 0 fail

| Check | Proof | Result |
| --- | --- | --- |
| C1 | `run unit / ✓ rejects missing or invalid LOG_LEVEL without exposing secrets` | pass |
| C2 | `run unit / ✓ rejects invalid HEALTH_CHECK_TIMEOUT_MS values` | pass |
| C3 | `run unit / ✓ parses valid LOG_LEVEL and HEALTH_CHECK_TIMEOUT_MS` | pass |
| C4 | `run e2e / ✓ GET /health returns 200 liveness payload without querying the database` | pass |
| C5 | `run e2e / ✓ GET /health/ready returns 200 when database responds` | pass |
| C6 | `run e2e / ✓ GET /health/ready returns 503 without leaking secrets on database failure or timeout` | pass |
| C7 | `run e2e / ✓ exempts health endpoints from global rate limiting` | pass |
| C8 | `run unit / ✓ emits single-line JSON to stdout and stderr by level` | pass |
| C9 | `run unit / ✓ filters log entries strictly below configured LOG_LEVEL` | pass |
| C10 | `run unit / ✓ recursively redacts sensitive keys across objects and arrays` | pass |
| C11 | `run unit / ✓ serializes circular references and Error instances safely` | pass |
| C12 | `run e2e / ✓ echoes a valid x-request-id header and includes it in the access log` | pass |
| C13 | `run e2e / ✓ generates a UUID v4 when x-request-id is missing or invalid` | pass |
| C14 | `run e2e / ✓ logs structured info JSON access entry with query-stripped path` | pass |
| C15 | `run unit / ✓ logs structured error JSON with derived statusCode and rethrows` | pass |
| C16 | `run unit / ✓ configures push and pull_request triggers for main and development` | pass |
| C17 | `run unit / ✓ configures Node 22, yarn frozen lockfile, and postgres 16 health check` | pass |
| C18 | `run unit / ✓ sets required non-secret CI env vars and generates ephemeral RS256 keys` | pass |
| C19 | `run unit / ✓ runs build, typecheck, lint:check, unit, and e2e commands` | pass |
| Build | `yarn build` | pass |
| Build | `yarn typecheck` | pass |
| Build | `yarn lint:check` | pass |

## Output

`Run unit` - exit 0

```
    ✓ forbids a user from patching their own role
    ✓ forbids a user from patching another name or email
    ✓ forbids a user from patching another user's role

PASS src/common/rate-limit/rate-limit.service.spec.ts
  RateLimitService
    ✓ enforces max requests per window and computes Retry-After (1 ms)
    ✓ keeps independent counters per IP and per bucket
    ✓ resets counters after the window expires or reset() is called (1 ms)

Test Suites: 13 passed, 13 total
Tests:       46 passed, 46 total
Snapshots:   0 total
Time:        2.575 s, estimated 275 s
Ran all test suites.
```

`Run e2e` - exit 0

```
    ✓ returns 429 with Retry-After after exceeding forgotPassword limit (5 ms)
    ✓ keeps accepting requests from a different IP while one IP is throttled (9 ms)
    ✓ returns 429 with Retry-After after exceeding global limit (30 ms)

PASS test/seed.e2e-spec.ts
  admin seed (e2e)
    ✓ creates one active admin with a bcrypt password (165 ms)
    ✓ leaves the existing admin unchanged on a second run (102 ms)
    ✓ exits with a non-zero status when a variable is missing and creates no user (518 ms)

Test Suites: 6 passed, 6 total
Tests:       49 passed, 49 total
Snapshots:   0 total
Time:        9.678 s, estimated 275 s
Ran all test suites.
```
