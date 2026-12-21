# M3 — Scale-Ready Specification

**Approved**: 2026-12-21 - user: "Você está autorizado a iniciar imediatamente o desenvolvimento dos módulos M3 e M4, sem necessidade de aguardar novas confirmações ou autorizações minhas."

## Problem Statement

After M2 (`m2-hardened-auth`), every authenticated request reads `role` and `isActive` directly from PostgreSQL (`AD-006`), and rate-limit counters live solely in process memory (`AD-005`). Running more than one API instance causes rate limits to diverge across replicas, and the hot path hits PostgreSQL on every guarded request. M3 introduces Redis via `ioredis` to cache `{ id, role, isActive }` with invalidation and database fallback, and promotes Redis to the primary atomic rate-limit counter store with in-process fallback (`AD-010`).

## Goals

- [ ] All Redis operational parameters (`REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`, `REDIS_ROLE_CACHE_TTL_SECONDS`, `REDIS_COMMAND_TIMEOUT_MS`) are configured via `.env`, documented in `.env.example`, and validated fail-fast at boot (`AD-009`).
- [ ] `UserService.findAccessById(id)` serves `{ id, role, isActive }` from Redis (`user:access:<id>`) on cache hit, populates Redis on miss, never caches credentials or OTPs, invalidates on role change and deactivation, and falls back to PostgreSQL on Redis failure/timeout (`AD-006`).
- [ ] `RateLimitService.consume(...)` enforces atomic fixed-window per-IP counters in Redis (`rate-limit:<bucket>:<ip>`) shared across instances with `1 <= retryAfterSeconds <= windowSeconds`, and falls back seamlessly to the in-process `Map` limiter when Redis fails or times out (`AD-010`).
- [ ] E2E tests prove cache hits, invalidation, Redis outage fallback, absence of sensitive cached fields, cross-instance shared rate limits, and rate-limit fallback against real PostgreSQL and Redis (`AD-007`).

## Out of Scope

| Feature | Reason |
| --- | --- |
| Health check endpoint, structured logs, CI pipeline | M4 — belongs to `m4-operations` |
| Redis Cluster / Sentinel / high-availability topologies | Forked projects configure deployment topology outside the base template |
| Caching user profiles (`name`, `email`), credentials, refresh tokens, or OTPs | Explicitly forbidden by `AD-006`; only `{ id, role, isActive }` is cached |
| Sliding-window log or token-bucket rate limiting | Fixed-window atomic counter preserves M2 contract and `Retry-After` semantics |
| Distributed cache locking / singleflight stampede protection | Unnecessary complexity for the base template |
| Caching negative (`null`) user lookups | Avoids holding stale negative entries after admin user creation |

---

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Redis client library | `ioredis` `5.8.2` installed offline with `--ignore-scripts` | Cached offline in `~/.cache/yarn/v6`; `--ignore-scripts` avoids rebuilding native `bcrypt` | y |
| Redis env variables | Required: `REDIS_HOST`, `REDIS_PORT` (`1..65535`), `REDIS_ROLE_CACHE_TTL_SECONDS` (`1..2147483647`), `REDIS_COMMAND_TIMEOUT_MS` (`1..2147483647`); optional: `REDIS_PASSWORD` | Enforces `AD-009` and safe integer bounds matching TCP ports, Redis TTLs, and Node timer limits | y |
| Cache key format & payload | `user:access:<id>` storing JSON `{"id":"...","role":"...","isActive":true}` with TTL `REDIS_ROLE_CACHE_TTL_SECONDS` | Namespaced, minimal, never stores password/hash/token/OTP (`AD-006`) | y |
| Malformed cached JSON | Treat as cache miss, log warning, read PostgreSQL, and overwrite key | Protects auth guard from corrupted cache entries without failing requests | default |
| Role-cache invalidation scope | Delete `user:access:<id>` on `UserService.patch` when `column === 'role'` and on `UserService.remove`, only when `affected !== 0` | Non-role updates (`name`, `email`) do not affect access control; failed/no-op DB writes must not evict valid entries | default |
| Rate-limit store precedence | Supersede `AD-005` with `AD-010`: Redis primary (`rate-limit:<bucket>:<ip>`), in-memory `Map` fallback on Redis error/timeout | Matches M3 roadmap exit criteria and caller authorization | y |
| Rate-limit atomic check | Lua script checks `GET >= max` before `INCR` and sets `PEXPIRE` when `count == 1` or `PTTL < 0` | Atomic across instances, avoids unbounded counter growth while blocked, and preserves exact remaining `PTTL` for `Retry-After` | default |
| `Retry-After` clamping | `Math.min(windowSeconds, Math.max(1, Math.ceil(pttlMs / 1000)))` | Guarantees integer string matching `1 <= retryAfter <= windowSeconds` even under sub-millisecond edge cases | default |
| `RateLimitService.reset()` | Clears in-process `Map` and deletes `rate-limit:*` via `SCAN` + `DEL` (never `FLUSHDB`/`FLUSHALL`) | Prevents wiping unrelated Redis keys such as `user:access:*` | default |
| E2E Redis env defaults | `test/support/database.ts` supplies local Redis defaults only when unset, leaving `src/config/env.ts` strictly fail-fast | Matches the M2 `EMAIL_USER`/`EMAIL_PASS` test-helper convention without mutating developer `.env` files | default |

**Open questions:** none - all resolved or logged above.

---

## User Stories

### P1: Redis client configuration & startup validation ⭐ MVP

**User Story**: As the operator of a forked project, I want Redis connection and timeout settings validated at boot and documented in `.env.example` and `docker-compose.yml`, so that misconfigured Redis environments fail fast without leaking secrets.

**Why P1**: Both the role cache and primary rate limiter depend on a validated, safely bounded Redis client (`AD-009`).

**Acceptance Criteria**:

1. IF any required Redis environment variable (`REDIS_HOST`, `REDIS_PORT`, `REDIS_ROLE_CACHE_TTL_SECONDS`, `REDIS_COMMAND_TIMEOUT_MS`) is missing, empty, or not a safe positive integer within bounds (`REDIS_PORT` in `1..65535`; `REDIS_ROLE_CACHE_TTL_SECONDS` and `REDIS_COMMAND_TIMEOUT_MS` in `1..2147483647`) THEN the system SHALL abort startup and throw an error listing only the offending variable key(s) without printing any variable value. <!-- unwanted-behavior -->
2. WHERE `REDIS_PASSWORD` is omitted or empty, the system SHALL pass startup validation and connect to Redis without sending an `AUTH` password. <!-- optional-feature -->
3. WHEN all required environment variables including Redis settings are valid at boot THEN the system SHALL return parsed numeric values for `REDIS_PORT`, `REDIS_ROLE_CACHE_TTL_SECONDS`, and `REDIS_COMMAND_TIMEOUT_MS`. <!-- event-driven -->
4. The repository SHALL document `REDIS_HOST`, `REDIS_PORT`, optional `REDIS_PASSWORD`, `REDIS_ROLE_CACHE_TTL_SECONDS`, and `REDIS_COMMAND_TIMEOUT_MS` in `.env.example` and define a `redis` service (`redis:alpine`, port `6379:6379`) in `docker-compose.yml`. <!-- ubiquitous -->
5. WHEN the Nest application initializes and shuts down THEN `RedisService` SHALL create an `ioredis` client configured with `commandTimeout: REDIS_COMMAND_TIMEOUT_MS`, log client errors without crashing the process on `'error'` events, and close the connection cleanly in `onModuleDestroy()`. <!-- event-driven -->

**Independent Test**: Run `validateEnv` with missing/out-of-range Redis keys and verify secret-free error output, run with omitted and present `REDIS_PASSWORD`, verify `.env.example` and `docker-compose.yml`, and verify `RedisService` initializes with `commandTimeout` and closes cleanly on destroy.

---

### P1: Redis role and `isActive` cache with invalidation & DB fallback ⭐ MVP

**User Story**: As the operator of a forked project, I want `role` and `isActive` reads cached in Redis and invalidated on role changes and deactivation, so that authenticated requests avoid redundant database queries while preserving immediate revocation and outage resilience.

**Why P1**: Directly delivers the M3 role cache exit criterion and `AD-006`.

**Acceptance Criteria**:

1. WHEN `UserService.findAccessById(id)` finds a valid JSON object `{ id, role, isActive }` matching the requested `id` at Redis key `user:access:<id>` THEN the system SHALL return that access object without querying PostgreSQL. <!-- event-driven -->
2. WHEN Redis returns no entry (or malformed JSON / mismatched `id`) for `user:access:<id>` THEN `UserService.findAccessById(id)` SHALL query PostgreSQL for `['id', 'role', 'isActive']`, store JSON `{ id, role, isActive }` in Redis with TTL `REDIS_ROLE_CACHE_TTL_SECONDS` seconds when found, and return `null` without caching when the user does not exist. <!-- event-driven -->
3. The system SHALL store only `{ id, role, isActive }` in `user:access:<id>` and SHALL never store passwords, password hashes, refresh tokens, or OTPs in Redis. <!-- ubiquitous -->
4. WHEN `UserService.patch(id, 'role', value)` updates a row (`affected !== 0`) THEN the system SHALL delete Redis key `user:access:<id>` so the next authenticated request observes the updated role. <!-- event-driven -->
5. WHEN `UserService.remove(id)` deactivates a user (`affected !== 0`) THEN the system SHALL delete Redis key `user:access:<id>` so the next authenticated request is rejected with `401`. <!-- event-driven -->
6. IF a Redis `GET`, `SET`, or `DEL` fails or times out THEN the system SHALL log the error server-side without failing the request: `findAccessById` falls back to PostgreSQL, failed cache writes still return the DB record, and failed invalidations do not roll back or fail the DB update. <!-- unwanted-behavior -->

**Independent Test**: Authenticate and hit a guarded route twice verifying the second call reads from Redis without querying PostgreSQL; assert the stored JSON contains only `id`, `role`, and `isActive`; demote an admin and assert the next request returns `403`; deactivate a user and assert the next request returns `401`; force Redis errors on `GET`/`SET`/`DEL` and verify DB fallback and write success.

---

### P1: Redis-primary rate limiting with atomic Lua script & in-memory fallback ⭐ MVP

**User Story**: As the operator of a forked project running multiple API replicas, I want rate-limit counters stored atomically in Redis with an automatic in-process fallback, so that limits hold consistently across instances and stay enforced during a Redis outage.

**Why P1**: Directly delivers the M3 rate-limiting exit criterion and `AD-010` (superseding `AD-005`).

**Acceptance Criteria**:

1. WHEN `RateLimitService.consume(bucket, ip, max, windowSeconds)` runs with Redis available THEN the system SHALL atomically check and increment `rate-limit:<bucket>:<ip>` via a Redis Lua script setting `PEXPIRE` to `windowSeconds * 1000` milliseconds on first hit (or missing TTL) and returning remaining TTL for blocked requests. <!-- event-driven -->
2. WHILE two `RateLimitService` instances share the same Redis server, the system SHALL enforce a single shared `max` request budget per `(bucket, ip)` within `windowSeconds`. <!-- state-driven -->
3. WHEN a client exceeds `max` requests within `windowSeconds` THEN `RateLimitGuard` SHALL return `429` with `{ "statusCode": 429, "message": "Too many requests" }` and a `Retry-After` integer header bounded by `1 <= retryAfter <= windowSeconds`, while keeping distinct IPs and buckets independent. <!-- event-driven -->
4. IF Redis fails or times out during `RateLimitService.consume(...)` THEN the system SHALL log the error server-side and fall back to the in-process `Map` limiter enforcing the same `(bucket, ip)`, `max`, `windowSeconds`, and `1 <= retryAfterSeconds <= windowSeconds` bounds. <!-- unwanted-behavior -->
5. WHEN `RateLimitService.reset()` is called THEN the system SHALL clear the in-process `Map` and remove only `rate-limit:*` keys from Redis (via `SCAN` + `DEL`), leaving `user:access:*` keys intact. <!-- event-driven -->
6. `RateLimitGuard.canActivate` SHALL await the asynchronous `RateLimitService.consume(...)` call, and existing e2e suites SHALL await `rateLimitService.reset()`. <!-- ubiquitous -->

**Independent Test**: Consume requests across two separate `RateLimitService` instances pointing at Redis until `max` is exceeded and assert the combined count blocks with `429` and bounded `Retry-After`; simulate Redis failure on `consume()` and assert in-memory fallback still allows up to `max` and blocks `max + 1` with bounded `Retry-After`; call `reset()` while a `user:access:<id>` key exists and verify only `rate-limit:*` keys are deleted.

---

## Edge Cases

- IF `UserService.patch(id, 'name', value)` or `patch(id, 'email', value)` is called THEN the system SHALL leave `user:access:<id>` intact (no unnecessary invalidation).
- IF `UserService.patch(id, 'role', value)` or `UserService.remove(id)` affects `0` rows THEN the system SHALL NOT delete `user:access:<id>`.
- IF Redis returns a negative or zero `PTTL` (e.g., `-1` or `0`) for an existing blocked rate-limit key THEN the Lua script SHALL restore `PEXPIRE` to `windowSeconds * 1000` and return `retryAfterSeconds` clamped to `[1, windowSeconds]`.
- IF Redis `PTTL` exceeds `windowSeconds * 1000` due to clock/config changes THEN the system SHALL clamp `retryAfterSeconds` down to `windowSeconds`.
- IF `REDIS_PASSWORD` is configured as whitespace-only (`"   "`) THEN the system SHALL treat it as absent and omit the password option from `ioredis`.
- IF `REDIS_COMMAND_TIMEOUT_MS` expires on a stalled Redis connection THEN `ioredis` rejects the promise so both `UserService` and `RateLimitService` trigger their fallback path without hanging requests.
- IF `RateLimitService.reset()` runs while Redis is unavailable THEN the system SHALL still clear the in-process `Map` and log the Redis error without throwing.

---

## Implicit-Requirement Dimensions Sweep

| Dimension | Resolution |
| --- | --- |
| Input validation & bounds | Safe positive integer bounds validated in `env.ts` (`REDIS_PORT` `1..65535`; TTL/timeout `1..2147483647`) (`BASE-44`–`BASE-46`); cached JSON schema checked strictly (`BASE-50`); `Retry-After` clamped to `[1, windowSeconds]` (`BASE-57`). |
| Failure / partial-failure states | Redis `GET`/`SET`/`DEL` failures fall back cleanly without failing requests or rolling back DB writes (`BASE-54`); Redis rate-limit failures fall back to in-memory `Map` (`BASE-58`). |
| Idempotency / retry / duplicate handling | `DEL` on `user:access:<id>` is idempotent; `reset()` uses `SCAN` + `DEL` safely and tolerates already-expired keys (`BASE-59`). |
| Auth boundaries & rate limits | Only `{ id, role, isActive }` is cached (`BASE-51`); immediate invalidation on role change (`BASE-52`) and deactivation (`BASE-53`); Redis-primary atomic per-IP/per-bucket rate limiting (`BASE-55`–`BASE-58`). |
| Concurrency / ordering | Rate-limit check/increment/expiry runs inside a single atomic Redis Lua script (`BASE-55`) so concurrent requests across instances cannot race past `max`. |
| Data lifecycle / expiry | Role cache expires after `REDIS_ROLE_CACHE_TTL_SECONDS` (`BASE-50`); rate-limit keys expire via `PEXPIRE` after `windowSeconds * 1000` ms (`BASE-55`); `null` lookups are not cached (`BASE-50`). |
| Observability | Redis client errors, malformed cache entries, and fallback triggers are logged server-side via Nest `Logger` without leaking secrets (`BASE-48`, `BASE-54`, `BASE-58`). Structured logging pipeline remains in M4. |
| External-dependency failure | Both `UserService` and `RateLimitService` degrade to PostgreSQL / in-process `Map` on Redis outage or command timeout (`BASE-54`, `BASE-58`). |
| State-transition integrity | Role change and deactivation invalidate `user:access:<id>` only after DB `affected !== 0` (`BASE-52`, `BASE-53`); blocked requests never increment the rate-limit counter past `max` (`BASE-55`). |

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| BASE-44 | P1: Redis client configuration & startup validation ⭐ MVP | In Tasks | Implementing |
| BASE-45 | P1: Redis client configuration & startup validation ⭐ MVP | In Tasks | Implementing |
| BASE-46 | P1: Redis client configuration & startup validation ⭐ MVP | In Tasks | Implementing |
| BASE-47 | P1: Redis client configuration & startup validation ⭐ MVP | In Tasks | Implementing |
| BASE-48 | P1: Redis client configuration & startup validation ⭐ MVP | In Tasks | Implementing |
| BASE-49 | P1: Redis role and `isActive` cache with invalidation & DB fallback ⭐ MVP | In Tasks | Implementing |
| BASE-50 | P1: Redis role and `isActive` cache with invalidation & DB fallback ⭐ MVP | In Tasks | Implementing |
| BASE-51 | P1: Redis role and `isActive` cache with invalidation & DB fallback ⭐ MVP | In Tasks | Implementing |
| BASE-52 | P1: Redis role and `isActive` cache with invalidation & DB fallback ⭐ MVP | In Tasks | Implementing |
| BASE-53 | P1: Redis role and `isActive` cache with invalidation & DB fallback ⭐ MVP | In Tasks | Implementing |
| BASE-54 | P1: Redis role and `isActive` cache with invalidation & DB fallback ⭐ MVP | In Tasks | Implementing |
| BASE-55 | P1: Redis-primary rate limiting with atomic Lua script & in-memory fallback ⭐ MVP | In Tasks | Implementing |
| BASE-56 | P1: Redis-primary rate limiting with atomic Lua script & in-memory fallback ⭐ MVP | In Tasks | Implementing |
| BASE-57 | P1: Redis-primary rate limiting with atomic Lua script & in-memory fallback ⭐ MVP | In Tasks | Implementing |
| BASE-58 | P1: Redis-primary rate limiting with atomic Lua script & in-memory fallback ⭐ MVP | In Tasks | Implementing |
| BASE-59 | P1: Redis-primary rate limiting with atomic Lua script & in-memory fallback ⭐ MVP | In Tasks | Implementing |
| BASE-60 | P1: Redis-primary rate limiting with atomic Lua script & in-memory fallback ⭐ MVP | In Tasks | Implementing |

**ID format:** `BASE-[NUMBER]`

**Status values:** Pending → In Design → In Tasks → Implementing → Verified

**Coverage:** 17 total, 17 mapped to tasks, 0 unmapped

---

## Sources

- `ROADMAP.md` — M3 exit criteria (role cache in Redis with invalidation and DB fallback; Redis-primary rate limiting with in-memory fallback).
- `.specs/STATE.md` — `AD-005` (superseded by `AD-010`), `AD-006` (role/`isActive` cache), `AD-007` (real DB/Redis e2e tests), `AD-009` (all configurable constants from `.env`), `AD-010` (Redis-primary rate limiting with in-memory fallback).
- `AGENTS.md` — stack and testing conventions.

---

## Success Criteria

- [ ] Startup validation enforces `REDIS_HOST`, `REDIS_PORT` (`1..65535`), `REDIS_ROLE_CACHE_TTL_SECONDS`, and `REDIS_COMMAND_TIMEOUT_MS` (`1..2147483647`), allows optional `REDIS_PASSWORD`, never leaks values, and `.env.example` + `docker-compose.yml` document Redis.
- [ ] `user:access:<id>` stores only `{ id, role, isActive }` with TTL, serves cache hits without querying PostgreSQL, invalidates on role change (`403`) and deactivation (`401`), and falls back to PostgreSQL on Redis error/timeout.
- [ ] `RateLimitService` enforces shared atomic fixed-window counters in Redis across instances via Lua script, returns `429` with `1 <= Retry-After <= windowSeconds`, falls back to in-memory `Map` on Redis error/timeout, and scopes `reset()` to `rate-limit:*`.
- [ ] All unit tests, e2e tests (against real PostgreSQL and Redis), `yarn build`, `yarn typecheck`, and `yarn lint:check` pass cleanly with zero open handles.
