# M3 — Scale-Ready Tasks

## Execution Protocol (MANDATORY -- do not skip)

Implement these tasks with the `tlc-spec-driven` skill: **activate it by name and follow its Execute flow and Critical Rules.** Do not search for skill files by filesystem path. The skill is the source of truth for the full flow (per-task cycle, sub-agent delegation, the walk, check_proofs, the Verifier and the screens sub-agent).

**If the skill cannot be activated, STOP and tell the user - do not proceed without it.**

---

**Design**: `.specs/features/m3-scale-ready/design.md`
**Status**: Done
**Approved**: 2026-12-21 - user: "Você está autorizado a iniciar imediatamente o desenvolvimento dos módulos M3 e M4, sem necessidade de aguardar novas confirmações ou autorizações minhas."
**Build**: `yarn build; yarn typecheck; yarn lint:check`
**Run unit**: `yarn test --runInBand --verbose`
**Run e2e**: `yarn test:e2e --runInBand --verbose`

---

## Test Coverage Matrix

> Generated from codebase, project guidelines, and spec - confirm before Execute. Guidelines found: `AGENTS.md` (e2e against real DB/Redis for behaviour, unit for pure logic), `package.json` Jest config, `test/jest-e2e.json`.

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| --- | --- | --- | --- | --- |
| Config / validator (`env.ts`) | unit | Missing/empty Redis keys, port/TTL/timeout bounds, optional `REDIS_PASSWORD`, no secret leakage, valid parse | `src/config/*.spec.ts` | `yarn test` |
| `RedisService` wrapper | unit | Client options (`commandTimeout`, optional trimmed password), error logging handler, `deleteByPattern` `SCAN` loop, clean `onModuleDestroy` | `src/common/redis/*.spec.ts` | `yarn test` |
| `UserService` cache-aside & invalidation | unit | Hit skips DB, miss/malformed JSON reads DB & sets TTL, `null` not cached, role patch & deactivate delete key only when `affected !== 0`, Redis error fallbacks | `src/user/*.spec.ts` | `yarn test` |
| `UserService` + `AuthGuard` Redis cache | e2e | Real PostgreSQL + Redis: cache hit (no extra DB query), exact payload (no credentials/OTP), invalidation on role change (`403`) and deactivation (`401`), Redis failure fallback | `test/user-cache.e2e-spec.ts` | `yarn test:e2e` |
| `RateLimitService` (Lua + fallback) | unit | Lua script allow/block + clamped `Retry-After`, negative/excess `PTTL`, Redis error fallback to in-memory `Map`, scoped `reset()` | `src/common/rate-limit/*.spec.ts` | `yarn test` |
| `RateLimitGuard` / shared Redis limits | e2e | Real PostgreSQL + Redis: two `RateLimitService` instances sharing budget, `429` with `1 <= Retry-After <= windowSeconds`, distinct IP isolation, Redis failure fallback, `reset()` preserves `user:access:*` | `test/rate-limit.e2e-spec.ts` | `yarn test:e2e` |
| Dependency / `.env.example` / `docker-compose.yml` / module wiring | none | Build gate only | - | build |

## Gate Check Commands

> Generated from codebase - confirm before Execute.

| Gate Level | When to Use | Command |
| --- | --- | --- |
| Quick | After tasks with unit tests only | `yarn test --runInBand` |
| Full | After tasks with e2e/integration tests | `yarn test --runInBand && yarn test:e2e --runInBand` |
| Build | Dependency, config-doc, and module-wiring tasks | `yarn build && yarn typecheck && yarn lint:check` |

---

## Execution Plan

Phases are ordered and run sequentially - each phase completes before the next begins, and tasks within a phase execute in order.

### Phase 1: Redis dependency, env config, and Compose service

```
T1 → T2 → T3
```

### Phase 2: Global Redis module and client service

```
T4 → T5
```

### Phase 3: Redis role & `isActive` cache with invalidation & DB fallback

```
T6 → T7
```

### Phase 4: Redis-primary rate limiting with atomic Lua script & in-memory fallback

```
T8 → T9
```

---

## Task Breakdown

### Phase 1: Redis dependency, env config, and Compose service

#### T1: Install ioredis offline without native scripts

**What**: Add `ioredis@5.8.2` using `yarn add --offline --ignore-scripts ioredis@5.8.2` so `bcrypt` native bindings remain untouched.
**Where**: `package.json`, `yarn.lock`
**Depends on**: None
**Reuses**: Existing offline Yarn cache (`~/.cache/yarn/v6`)
**Requirement**: BASE-48

**Done when**:

- [x] `ioredis` `5.8.2` is listed under `dependencies` in `package.json` and locked in `yarn.lock`
- [x] `bcrypt` native binding loads without rebuild errors
- [x] Gate check passes: `yarn build && yarn typecheck && yarn lint:check`

**Tests**: none
**Gate**: build

**Commit**: `chore(deps): add ioredis 5.8.2 offline without scripts`

---

#### T2: Validate Redis environment variables with unit tests

**What**: Extend `src/config/env.ts` to validate `REDIS_HOST`, `REDIS_PORT` (`1..65535`), optional `REDIS_PASSWORD`, `REDIS_ROLE_CACHE_TTL_SECONDS` (`1..2147483647`), and `REDIS_COMMAND_TIMEOUT_MS` (`1..2147483647`) without echoing values, and update `src/config/env.spec.ts`.
**Where**: `src/config/env.ts`, `src/config/env.spec.ts`
**Depends on**: T1
**Reuses**: Existing `nonEmptyString()`, `positiveInt()`, and `validateEnv()` helpers
**Requirement**: BASE-44, BASE-45, BASE-46

**Done when**:

- [x] Missing/empty/out-of-range Redis keys throw naming only offending keys with no secret values (including `REDIS_PASSWORD`)
- [x] Omitted or empty `REDIS_PASSWORD` passes validation
- [x] Valid env parses `REDIS_PORT`, `REDIS_ROLE_CACHE_TTL_SECONDS`, and `REDIS_COMMAND_TIMEOUT_MS` as numbers
- [x] Gate check passes: `yarn test --runInBand`
- [x] Test count: all existing env tests plus new Redis env tests pass

**Tests**: unit
**Gate**: quick

**Commit**: `feat(config): validate Redis environment variables at startup`

---

#### T3: Document Redis env vars and add Redis service to Compose

**What**: Document `REDIS_HOST`, `REDIS_PORT`, commented optional `REDIS_PASSWORD`, `REDIS_ROLE_CACHE_TTL_SECONDS`, and `REDIS_COMMAND_TIMEOUT_MS` in `.env.example`, and add a `redis` service (`redis:alpine`, port `6379:6379`) to `docker-compose.yml`.
**Where**: `.env.example`, `docker-compose.yml`
**Depends on**: T2
**Reuses**: Existing `.env.example` and `docker-compose.yml` format
**Requirement**: BASE-47

**Done when**:

- [x] `.env.example` lists all 5 `REDIS_*` variables with recommended example values
- [x] `docker-compose.yml` defines a `redis` service using `redis:alpine` exposing `6379:6379`
- [x] Gate check passes: `yarn build && yarn typecheck && yarn lint:check`

**Tests**: none
**Gate**: build

**Commit**: `chore(infra): add redis service to compose and document env vars`

---

### Phase 2: Global Redis module and client service

#### T4: Create RedisService wrapping ioredis with unit tests

**What**: Create `src/common/redis/redis.service.ts` wrapping `ioredis` with `commandTimeout`, optional trimmed `password`, `enableOfflineQueue: false`, `maxRetriesPerRequest: 1`, `'error'` event logging, `get`, `set`, `del`, `eval`, `SCAN`-based `deleteByPattern`, and clean `onModuleDestroy()`, with co-located unit tests in `src/common/redis/redis.service.spec.ts`.
**Where**: `src/common/redis/redis.service.ts`, `src/common/redis/redis.service.spec.ts`
**Depends on**: T3
**Reuses**: `ConfigService`, Nest `Logger`, `ioredis`
**Requirement**: BASE-48

**Done when**:

- [x] Client receives `commandTimeout`, `enableOfflineQueue: false`, `maxRetriesPerRequest: 1`, and omits `password` when unset or whitespace-only
- [x] `'error'` listener logs without throwing unhandled errors
- [x] `deleteByPattern` uses `SCAN` + `DEL` in batches and never calls `KEYS` or `FLUSHDB`/`FLUSHALL`
- [x] `onModuleDestroy` calls `quit()` and falls back to `disconnect()` on error
- [x] Gate check passes: `yarn test --runInBand`
- [x] Test count: all RedisService unit tests pass alongside existing unit tests

**Tests**: unit
**Gate**: quick

**Commit**: `feat(redis): add RedisService wrapper with timeout and safe cleanup`

---

#### T5: Create global RedisModule and register in AppModule

**What**: Create `@Global()` `src/common/redis/redis.module.ts` exporting `RedisService`, import it in `src/app.module.ts`, and add local test Redis defaults (only when unset) in `test/support/database.ts` mirroring M2's `EMAIL_USER`/`EMAIL_PASS` helper convention.
**Where**: `src/common/redis/redis.module.ts`, `src/app.module.ts`, `test/support/database.ts`
**Depends on**: T4
**Reuses**: `@Global()` pattern from `src/common/rate-limit/rate-limit.module.ts`, `useTestDatabase()` in `test/support/database.ts`
**Requirement**: BASE-48

**Done when**:

- [x] `RedisModule` is globally exported and registered in `AppModule`
- [x] `useTestDatabase()` provides local Redis defaults only when `REDIS_*` vars are unset, keeping `validateEnv` strictly fail-fast
- [x] Gate check passes: `yarn build && yarn typecheck && yarn lint:check`

**Tests**: none
**Gate**: build

**Commit**: `feat(redis): register global RedisModule and test env defaults`

---

### Phase 3: Redis role & `isActive` cache with invalidation & DB fallback

#### T6: Add Redis role and isActive cache with invalidation to UserService

**What**: Inject `RedisService` and `ConfigService` into `src/user/user.service.ts` to serve `findAccessById(id)` from `user:access:<id>` with strict JSON validation, TTL population on miss (never caching `null`), targeted `DEL` on `patch(id, 'role', ...)` and `remove(id)` when `affected !== 0`, and graceful logging + DB fallback on Redis errors; update unit tests in `src/user/user.service.spec.ts`.
**Where**: `src/user/user.service.ts`, `src/user/user.service.spec.ts`
**Depends on**: T5
**Reuses**: `RedisService` from T4, existing `UserAccess` type and repository queries
**Requirement**: BASE-49, BASE-50, BASE-51, BASE-52, BASE-53, BASE-54

**Done when**:

- [x] Valid cache hit returns `{ id, role, isActive }` without calling `userRepository.findOne`
- [x] Miss or malformed JSON / mismatched `id` queries DB, caches `{ id, role, isActive }` with `REDIS_ROLE_CACHE_TTL_SECONDS`, and does not cache `null`
- [x] `patch` invalidates `user:access:<id>` only when `column === 'role'` and `affected !== 0`; `remove` invalidates only when `affected !== 0`
- [x] Redis `GET`/`SET`/`DEL` failures log errors and fall back cleanly without failing requests or rolling back DB writes
- [x] Gate check passes: `yarn test --runInBand`
- [x] Test count: all UserService unit tests pass alongside existing unit tests

**Tests**: unit
**Gate**: quick

**Commit**: `feat(user): cache role and isActive in Redis with invalidation and fallback`

---

#### T7: Add PostgreSQL and Redis e2e tests for role cache

**What**: Create `test/user-cache.e2e-spec.ts` exercising real PostgreSQL and Redis to verify cache hit skips DB query, cached JSON contains strictly `{ id, role, isActive }` (no password/hash/token/OTP), role demotion invalidates cache (`403` on next admin call), deactivation invalidates cache (`401` on next call), non-role patch leaves cache key intact, and Redis `GET`/`SET`/`DEL` errors fall back cleanly.
**Where**: `test/user-cache.e2e-spec.ts`
**Depends on**: T6
**Reuses**: `createTestApp()`, `resetDatabase()`, `truncate()` from `test/support/database.ts`
**Requirement**: BASE-49, BASE-50, BASE-51, BASE-52, BASE-53, BASE-54

**Done when**:

- [x] E2E verifies cache hit, payload shape (no credentials/OTP), role-change invalidation (`403`), deactivation invalidation (`401`), non-role patch retention, and Redis error fallback
- [x] Gate check passes: `yarn test --runInBand && yarn test:e2e --runInBand`
- [x] Test count: all unit and e2e tests pass with zero open handles

**Tests**: e2e
**Gate**: full

**Commit**: `test(user): add e2e coverage for Redis role cache and fallback`

---

### Phase 4: Redis-primary rate limiting with atomic Lua script & in-memory fallback

#### T8: Move RateLimitService to Redis-primary Lua script with in-memory fallback

**What**: Update `src/common/rate-limit/rate-limit.service.ts` to inject `RedisService`, run an atomic Lua script on `rate-limit:<bucket>:<ip>` returning clamped `1 <= retryAfterSeconds <= windowSeconds`, fall back to the existing in-process `Map` on Redis error/timeout, and scope async `reset()` to `rate-limit:*`; update `src/common/rate-limit/rate-limit.guard.ts` to await `consume(...)` and update unit tests in `src/common/rate-limit/rate-limit.service.spec.ts`.
**Where**: `src/common/rate-limit/rate-limit.service.ts`, `src/common/rate-limit/rate-limit.guard.ts`, `src/common/rate-limit/rate-limit.service.spec.ts`
**Depends on**: T7
**Reuses**: `RedisService` from T4, existing in-memory `Map` logic in `RateLimitService`
**Requirement**: BASE-55, BASE-57, BASE-58, BASE-59, BASE-60

**Done when**:

- [x] `consume()` executes atomic Lua script via `RedisService.eval` and clamps `retryAfterSeconds` to `[1, windowSeconds]`
- [x] Redis error/timeout logs server-side and falls back seamlessly to in-memory `Map` limiter
- [x] `reset()` clears in-memory `Map` and calls `deleteByPattern('rate-limit:*')` without failing if Redis errors
- [x] `RateLimitGuard.canActivate` awaits `consume(...)`
- [x] Gate check passes: `yarn test --runInBand`
- [x] Test count: all RateLimitService unit tests pass alongside existing unit tests

**Tests**: unit
**Gate**: quick

**Commit**: `feat(rate-limit): use atomic Redis Lua limiter with in-memory fallback`

---

#### T9: Await async reset in e2e suites and add Redis shared-limit & fallback e2e tests

**What**: Update `beforeEach` hooks in `test/auth.e2e-spec.ts`, `test/user.e2e-spec.ts`, and `test/rate-limit.e2e-spec.ts` to `await rateLimitService.reset()`, and add e2e tests in `test/rate-limit.e2e-spec.ts` verifying shared counters across two `RateLimitService` instances against real Redis, fallback to in-memory `Map` when Redis fails, and `reset()` preserving `user:access:*` keys.
**Where**: `test/auth.e2e-spec.ts`, `test/user.e2e-spec.ts`, `test/rate-limit.e2e-spec.ts`
**Depends on**: T8
**Reuses**: Existing `rate-limit.e2e-spec.ts`, `auth.e2e-spec.ts`, and `user.e2e-spec.ts` harnesses
**Requirement**: BASE-55, BASE-56, BASE-57, BASE-58, BASE-59, BASE-60

**Done when**:

- [x] All e2e suites await `rateLimitService.reset()` cleanly
- [x] E2E proves two `RateLimitService` instances share one Redis counter budget
- [x] E2E proves Redis failure triggers in-memory fallback returning `429` with `1 <= Retry-After <= windowSeconds`
- [x] E2E proves `reset()` removes `rate-limit:*` keys while leaving `user:access:*` keys intact
- [x] Gate check passes: `yarn test --runInBand && yarn test:e2e --runInBand`
- [x] Test count: all unit and e2e tests pass with zero open handles

**Tests**: e2e
**Gate**: full

**Commit**: `test(rate-limit): await async reset and verify shared Redis and fallback`

---

## Checks

**C1** - Missing, empty, or out-of-range Redis env keys abort startup listing only offending keys without echoing values (BASE-44, AC 1)
Proof: run unit | ✓ throws listing invalid or out-of-range Redis keys without exposing values

**C2** - Omitted or empty `REDIS_PASSWORD` passes startup validation (BASE-45, AC 2)
Proof: run unit | ✓ allows omitted or empty REDIS_PASSWORD

**C3** - Valid Redis env vars parse `REDIS_PORT`, `REDIS_ROLE_CACHE_TTL_SECONDS`, and `REDIS_COMMAND_TIMEOUT_MS` as numbers (BASE-46, AC 3)
Proof: run unit | ✓ parses a complete valid environment

**C4** - `.env.example` documents all 5 `REDIS_*` vars and `docker-compose.yml` defines `redis:alpine` on `6379:6379` (BASE-47, AC 4)
Proof: `grep -q "REDIS_HOST" .env.example && grep -q "REDIS_PORT" .env.example && grep -q "REDIS_PASSWORD" .env.example && grep -q "REDIS_ROLE_CACHE_TTL_SECONDS" .env.example && grep -q "REDIS_COMMAND_TIMEOUT_MS" .env.example && grep -q "redis:" docker-compose.yml && grep -q "redis:alpine" docker-compose.yml && grep -q "6379:6379" docker-compose.yml`

**C5** - `RedisService` configures `commandTimeout`, omits blank password, logs `'error'` events safely, scans on `deleteByPattern`, and closes on destroy (BASE-48, AC 5)
Proof: `yarn test --runInBand src/common/redis/redis.service.spec.ts`

**C6** - `UserService.findAccessById` returns valid cached `user:access:<id>` without querying PostgreSQL (BASE-49, AC 1)
Proof: run e2e | ✓ serves cached user access from Redis without querying PostgreSQL

**C7** - Cache miss or malformed JSON reads PostgreSQL, populates `user:access:<id>` with TTL, and does not cache `null` (BASE-50, AC 2)
Proof: run unit | ✓ queries PostgreSQL on miss or malformed JSON and does not cache null

**C8** - Redis `user:access:<id>` stores strictly `{ id, role, isActive }` with no credentials or OTPs (BASE-51, AC 3)
Proof: run e2e | ✓ stores only id, role, and isActive in Redis with TTL

**C9** - Role change invalidates `user:access:<id>` so the next admin request returns `403` (BASE-52, AC 4)
Proof: run e2e | ✓ invalidates cached access on role change so demoted admin gets 403

**C10** - User deactivation invalidates `user:access:<id>` so the next request returns `401` (BASE-53, AC 5)
Proof: run e2e | ✓ invalidates cached access on deactivation so next request gets 401

**C11** - Redis `GET`/`SET`/`DEL` failures log and fall back to PostgreSQL without failing requests or rolling back DB writes (BASE-54, AC 6)
Proof: run e2e | ✓ falls back to PostgreSQL and keeps DB writes working when Redis fails

**C12** - `RateLimitService.consume` enforces atomic fixed-window counts in Redis via Lua script (BASE-55, AC 1)
Proof: run unit | ✓ executes atomic Lua script and clamps Retry-After within window bounds

**C13** - Two `RateLimitService` instances sharing Redis enforce one combined `max` budget (BASE-56, AC 2)
Proof: run e2e | ✓ shares rate-limit counters across two RateLimitService instances via Redis

**C14** - Exceeding a Redis-backed limit returns `429` with `Retry-After` integer in `[1, windowSeconds]` and keeps other IPs unaffected (BASE-57, AC 3)
Proof: run e2e | ✓ returns 429 with Retry-After after exceeding login limit

**C15** - Redis failure/timeout during `consume()` falls back to the in-process `Map` limiter with bounded `Retry-After` (BASE-58, AC 4)
Proof: run e2e | ✓ falls back to in-memory rate limiting when Redis fails

**C16** - `RateLimitService.reset()` clears only `rate-limit:*` keys and leaves `user:access:*` keys intact (BASE-59, AC 5)
Proof: run e2e | ✓ resets only rate-limit keys while preserving user access cache keys

**C17** - `RateLimitGuard` awaits async `consume()` and existing e2e suites await async `reset()` cleanly (BASE-60, AC 6)
Proof: run e2e | ✓ keeps accepting requests from a different IP while one IP is throttled

---

## Handoff

The feature's live state, written as it happens - a compaction gives no warning.

**Settled mid-build:** none
**Dispatched:** M3 Batch Worker 1 (T1–T7, Phases 1–3) returned on 2026-12-21; M3 Batch Worker 2 (T8–T9, Phase 4) returned on 2026-12-21
**Walked:** not walked yet - the feature has no screen

---

## Phase Execution Map

```
Phase 1 → Phase 2 → Phase 3 → Phase 4

Phase 1:  T1 → T2 → T3
Phase 2:  T4 → T5
Phase 3:  T6 → T7
Phase 4:  T8 → T9
```

Execution is strictly sequential - there is no intra-phase parallelism.
