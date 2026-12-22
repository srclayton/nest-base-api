# m3-scale-ready proofs

**HEAD**: ef6b0a9
**Tree**: clean
**Shell**: /bin/sh
**Result**: 20 pass, 0 fail

| Check | Proof | Result |
| --- | --- | --- |
| C1 | `run unit / ✓ throws listing invalid or out-of-range Redis keys without exposing values` | pass |
| C2 | `run unit / ✓ allows omitted or empty REDIS_PASSWORD` | pass |
| C3 | `run unit / ✓ parses a complete valid environment` | pass |
| C4 | `grep -q "REDIS_HOST" .env.example && grep -q "REDIS_PORT" .env.example && grep -q "REDIS_PASSWORD" .env.exampl` | pass |
| C5 | `yarn test --runInBand src/common/redis/redis.service.spec.ts` | pass |
| C6 | `run e2e / ✓ serves cached user access from Redis without querying PostgreSQL` | pass |
| C7 | `run unit / ✓ queries PostgreSQL on miss or malformed JSON and does not cache null` | pass |
| C8 | `run e2e / ✓ stores only id, role, and isActive in Redis with TTL` | pass |
| C9 | `run e2e / ✓ invalidates cached access on role change so demoted admin gets 403` | pass |
| C10 | `run e2e / ✓ invalidates cached access on deactivation so next request gets 401` | pass |
| C11 | `run e2e / ✓ falls back to PostgreSQL and keeps DB writes working when Redis fails` | pass |
| C12 | `run unit / ✓ executes atomic Lua script and clamps Retry-After within window bounds` | pass |
| C13 | `run e2e / ✓ shares rate-limit counters across two RateLimitService instances via Redis` | pass |
| C14 | `run e2e / ✓ returns 429 with Retry-After after exceeding login limit` | pass |
| C15 | `run e2e / ✓ falls back to in-memory rate limiting when Redis fails` | pass |
| C16 | `run e2e / ✓ resets only rate-limit keys while preserving user access cache keys` | pass |
| C17 | `run e2e / ✓ keeps accepting requests from a different IP while one IP is throttled` | pass |
| Build | `yarn build` | pass |
| Build | `yarn typecheck` | pass |
| Build | `yarn lint:check` | pass |

## Output

`Run unit` - exit 0

```
    ✓ allows omitted or empty REDIS_PASSWORD

PASS src/user/user.policy.spec.ts
  canPatchUser
    ✓ allows an admin to patch every property of any user
    ✓ allows a user to patch their own name and email
    ✓ forbids a user from patching their own role
    ✓ forbids a user from patching another name or email
    ✓ forbids a user from patching another user's role

Test Suites: 9 passed, 9 total
Tests:       36 passed, 36 total
Snapshots:   0 total
Time:        2.583 s, estimated 4 s
Ran all test suites.
```

`Run e2e` - exit 0

```
    ✓ falls back to in-memory rate limiting when Redis fails (9 ms)
    ✓ resets only rate-limit keys while preserving user access cache keys (2 ms)

PASS test/migrations.e2e-spec.ts
  initial schema migration
    ✓ creates the user and one_time_password tables on an empty database (78 ms)
    ✓ rejects a role outside the enum domain (66 ms)
    ✓ applies no migration when run a second time (50 ms)
    ✓ boots the app with synchronize disabled without altering the migrated schema (113 ms)

Test Suites: 6 passed, 6 total
Tests:       49 passed, 49 total
Snapshots:   0 total
Time:        10.887 s, estimated 11 s
Ran all test suites.
```

`grep -q "REDIS_HOST" .env.example && grep -q "REDIS_PORT" .env.example && grep -q "REDIS_PASSWORD" .env.exampl` - exit 0

```
(no output)
```

`yarn test --runInBand src/common/redis/redis.service.spec.ts` - exit 0

```
$ jest --passWithNoTests --runInBand src/common/redis/redis.service.spec.ts
Done in 2.06s.
PASS src/common/redis/redis.service.spec.ts
  RedisService
    ✓ configures commandTimeout and omits blank password (3 ms)
    ✓ logs client error events without throwing (1 ms)
    ✓ delegates get, set with EX, del, and eval to ioredis (1 ms)
    ✓ scans and deletes keys in batches for deleteByPattern
    ✓ calls quit on destroy and falls back to disconnect on error (1 ms)

Test Suites: 1 passed, 1 total
Tests:       5 passed, 5 total
Snapshots:   0 total
Time:        1.706 s
Ran all test suites matching /src\/common\/redis\/redis.service.spec.ts/i.
```
