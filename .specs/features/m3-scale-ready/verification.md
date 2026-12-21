# m3-scale-ready verification

**Verdict**: PASS (all round 1 findings closed in e8c37f9)
**Proofs**: `proofs.md` (round 2, regenerated after e8c37f9)
**Verifier**: independent sub-agent (author != verifier)

## Checks

| Check | Test | Holds |
| --- | --- | --- |
| C1 | `src/config/env.spec.ts` `throws listing invalid or out-of-range Redis keys without exposing values` | yes |
| C2 | `src/config/env.spec.ts` `allows omitted or empty REDIS_PASSWORD` | yes |
| C3 | `src/config/env.spec.ts` `parses a complete valid environment` | yes |
| C4 | `grep -q "REDIS_HOST" .env.example && grep -q "REDIS_PORT" .env.example && grep -q "REDIS_PASSWORD" .env.example && grep -q "REDIS_ROLE_CACHE_TTL_SECONDS" .env.example && grep -q "REDIS_COMMAND_TIMEOUT_MS" .env.example && grep -q "redis:" docker-compose.yml && grep -q "redis:alpine" docker-compose.yml && grep -q "6379:6379" docker-compose.yml` | yes - closed in e8c37f9 |
| C5 | `yarn test --runInBand src/common/redis/redis.service.spec.ts` | yes - closed in e8c37f9 |
| C6 | `test/user-cache.e2e-spec.ts` `serves cached user access from Redis without querying PostgreSQL` | yes |
| C7 | `src/user/user.service.spec.ts` `queries PostgreSQL on miss or malformed JSON and does not cache null` | yes |
| C8 | `test/user-cache.e2e-spec.ts` `stores only id, role, and isActive in Redis with TTL` | yes |
| C9 | `test/user-cache.e2e-spec.ts` `invalidates cached access on role change so demoted admin gets 403` | yes |
| C10 | `test/user-cache.e2e-spec.ts` `invalidates cached access on deactivation so next request gets 401` | yes |
| C11 | `test/user-cache.e2e-spec.ts` `falls back to PostgreSQL and keeps DB writes working when Redis fails` | yes |
| C12 | `src/common/rate-limit/rate-limit.service.spec.ts` `executes atomic Lua script and clamps Retry-After within window bounds` | yes |
| C13 | `test/rate-limit.e2e-spec.ts` `shares rate-limit counters across two RateLimitService instances via Redis` | yes |
| C14 | `test/rate-limit.e2e-spec.ts` `returns 429 with Retry-After after exceeding login limit` | yes - closed in e8c37f9 |
| C15 | `test/rate-limit.e2e-spec.ts` `falls back to in-memory rate limiting when Redis fails` | yes |
| C16 | `test/rate-limit.e2e-spec.ts` `resets only rate-limit keys while preserving user access cache keys` | yes |
| C17 | `test/rate-limit.e2e-spec.ts` `keeps accepting requests from a different IP while one IP is throttled` | yes |

## Findings

| Finding | Evidence | Fix | Closed |
| --- | --- | --- | --- |
| C4's grep proof omits 3 of the 5 `REDIS_*` variables in `.env.example` and the `redis:` service header in `docker-compose.yml` (files themselves are correct at `.env.example:27-32` and `docker-compose.yml:35-38`) | `.specs/features/m3-scale-ready/tasks.md:300-301` — command only checks `REDIS_ROLE_CACHE_TTL_SECONDS`, `REDIS_COMMAND_TIMEOUT_MS`, `redis:alpine`, and `6379:6379` | Extend C4's proof command to grep for `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`, `REDIS_ROLE_CACHE_TTL_SECONDS`, and `REDIS_COMMAND_TIMEOUT_MS` in `.env.example` and `redis:` in `docker-compose.yml` | e8c37f9 |
| C5's proof line selects only 1 of 4 `RedisService` unit tests, so it stays green if `'error'` logging, `SCAN`-based `deleteByPattern`, or `onModuleDestroy` break (sibling tests exist and pass at `src/common/redis/redis.service.spec.ts:71-165`) | `.specs/features/m3-scale-ready/tasks.md:303-304` — proof cites only `✓ configures commandTimeout and omits blank password` | Split C5 into separate checks or list all 4 proof lines (`configures commandTimeout and omits blank password`, `logs client error events without throwing`, `scans and deletes keys in batches for deleteByPattern`, `calls quit on destroy and falls back to disconnect on error`) | e8c37f9 |
| C14's test does not assert the exact `429` JSON body `{ statusCode: 429, message: 'Too many requests' }` required by AC 3 (the guard returns it at `src/common/rate-limit/rate-limit.guard.ts:65-71`) | `test/rate-limit.e2e-spec.ts:70-75` (also lines `102-108` and `159-165`) assert only `statusCode === 429` and `Retry-After` bounds | Assert `blocked.json()` equals `{ statusCode: 429, message: 'Too many requests' }` in `test/rate-limit.e2e-spec.ts` (and note distinct-IP isolation is proved by C17's test) | e8c37f9 |
