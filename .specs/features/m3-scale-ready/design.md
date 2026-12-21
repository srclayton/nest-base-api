# M3 — Scale-Ready Design

**Spec**: `.specs/features/m3-scale-ready/spec.md`
**Status**: Approved

---

## Architecture Overview

A global `RedisModule` exports a single `RedisService` wrapping `ioredis` (`5.8.2`) configured strictly from validated `ConfigService` values (`AD-009`). Both `UserService` (`AD-006`) and `RateLimitService` (`AD-010`, superseding `AD-005`) depend on `RedisService` and treat Redis failures or timeouts as non-fatal degradation triggers rather than request failures.

```mermaid
sequenceDiagram
    participant C as Client
    participant RG as RateLimitGuard
    participant RL as RateLimitService
    participant AG as AuthGuard
    participant US as UserService
    participant R as Redis (ioredis)
    participant DB as PostgreSQL

    C->>RG: HTTP Request
    RG->>RL: await consume(bucket, ip, max, windowSeconds)
    RL->>R: EVAL atomic Lua (rate-limit:<bucket>:<ip>)
    alt Redis OK
        R-->>RL: [allowed, pttlMs]
    else Redis error / timeout
        RL->>RL: Log error + consume in-memory Map
    end
    alt !allowed
        RL-->>RG: { allowed: false, retryAfterSeconds }
        RG-->>C: 429 + Retry-After
    end
    RG->>AG: Allowed
    AG->>US: await findAccessById(payload.sub)
    US->>R: GET user:access:<id>
    alt Valid cache hit
        R-->>US: {"id","role","isActive"}
    else Miss / malformed / Redis error
        US->>DB: SELECT id, role, isActive FROM user WHERE id = ?
        DB-->>US: row | null
        opt row found and Redis reachable
            US->>R: SET user:access:<id> json EX ttl
        end
    end
    US-->>AG: UserAccess | null
    AG-->>C: 401 if inactive/missing, else proceed
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
| --- | --- | --- |
| `validateEnv` / `positiveInt` | `src/config/env.ts` | Reuse `nonEmptyString()` and `positiveInt()` helpers for Redis env vars with safe upper bounds |
| Global module pattern | `src/common/rate-limit/rate-limit.module.ts` | Mirror `@Global()` module pattern for `RedisModule` so `UserModule` and `RateLimitModule` consume `RedisService` without circular imports |
| `UserService.findAccessById` / `patch` / `remove` | `src/user/user.service.ts` | Add cache-aside lookup and targeted invalidation inside existing methods |
| `RateLimitService` in-memory `Map` | `src/common/rate-limit/rate-limit.service.ts` | Reuse the existing `Map<string, BucketEntry>` logic as the automatic fallback method |
| `RateLimitGuard` | `src/common/rate-limit/rate-limit.guard.ts` | Change `canActivate` to `async` and `await rateLimitService.consume(...)` |
| `test/support/database.ts` | `test/support/database.ts` | Follow M2's `useTestDatabase()` pattern for optional test Redis env defaults |

### Integration Points

| System | Integration Method |
| --- | --- |
| `AppModule` | Import `RedisModule` globally (after `ConfigModule` / global config) |
| `UserService` | Inject `RedisService` and `ConfigService` (no `AuthModule` cycle introduced) |
| `RateLimitService` | Inject `RedisService` (from global `RedisModule`) |
| `docker-compose.yml` | Add `redis` service (`redis:alpine`, port `6379:6379`) alongside `database` |
| PostgreSQL + Redis (e2e) | Tests connect to `esquadri_test_m3` and `localhost:6379` |

---

## Components

### Redis Environment Config

- **Purpose**: Validate Redis host, port, optional password, role-cache TTL, and command timeout at startup without leaking secret values.
- **Location**: `src/config/env.ts`
- **Interfaces**:
  - `EnvConfig` extended with:
    - `REDIS_HOST: string`
    - `REDIS_PORT: number` (`1 <= n <= 65535`)
    - `REDIS_PASSWORD?: string` (optional)
    - `REDIS_ROLE_CACHE_TTL_SECONDS: number` (`1 <= n <= 2147483647`)
    - `REDIS_COMMAND_TIMEOUT_MS: number` (`1 <= n <= 2147483647`)
- **Dependencies**: `zod`
- **Reuses**: `nonEmptyString()`, `positiveInt()`, and `validateEnv()` error formatting

### `RedisService` & `RedisModule`

- **Purpose**: Own the shared `ioredis` connection lifecycle and expose minimal key/value, Lua `eval`, and pattern-delete primitives with bounded command timeouts.
- **Location**: `src/common/redis/redis.service.ts`, `src/common/redis/redis.module.ts`
- **Interfaces**:
  - `get(key: string): Promise<string | null>`
  - `set(key: string, value: string, ttlSeconds: number): Promise<void>`
  - `del(...keys: string[]): Promise<void>`
  - `eval(script: string, keys: string[], args: (string | number)[]): Promise<unknown>`
  - `deleteByPattern(pattern: string): Promise<void>` — iterates `SCAN cursor MATCH <pattern> COUNT 100` and deletes matched keys in batches; never calls `KEYS` or `FLUSHDB`/`FLUSHALL`
  - `onModuleDestroy(): Promise<void>` — calls `client.quit()` catching errors and falling back to `client.disconnect()`
- **Dependencies**: `ioredis@5.8.2`, `ConfigService`
- **Reuses**: Nest `@Global()` module pattern from `RateLimitModule`, `Logger` from `@nestjs/common`
- **Client configuration notes**:
  - `host`, `port`, `commandTimeout`, and `password` (set only when `REDIS_PASSWORD?.trim()` is non-empty)
  - Attach `client.on('error', (err) => this.logger.error(...))` so Redis outages never crash Node with unhandled error events
  - `maxRetriesPerRequest: 1` and `enableOfflineQueue: false` so commands fail quickly when Redis is unreachable instead of buffering until timeout

### `UserService` Role & `isActive` Cache

- **Purpose**: Serve `findAccessById` from Redis `user:access:<id>` with strict payload validation, DB fallback, and targeted invalidation on role change or deactivation.
- **Location**: `src/user/user.service.ts`
- **Interfaces**:
  - `findAccessById(id: string): Promise<UserAccess | null>` — cache-aside read with `parseCachedAccess(raw, expectedId)`
  - `patch(id: string, column: string, value: string)` — deletes `user:access:<id>` when `column === 'role'` and `user.affected !== 0`
  - `remove(id: string)` — deletes `user:access:<id>` when `response.affected !== 0`
- **Dependencies**: `Repository<User>`, `AuthService` (existing `forwardRef`), `RedisService`, `ConfigService`
- **Reuses**: `UserAccess` type and existing TypeORM queries

### `RateLimitService` & `RateLimitGuard`

- **Purpose**: Execute atomic fixed-window rate limiting in Redis as primary store and fall back seamlessly to the in-process `Map` limiter when Redis fails or times out.
- **Location**: `src/common/rate-limit/rate-limit.service.ts`, `src/common/rate-limit/rate-limit.guard.ts`
- **Interfaces**:
  - `consume(bucket: string, ip: string, max: number, windowSeconds: number, now?: number): Promise<RateLimitResult>`
  - `reset(): Promise<void>` — clears `this.buckets` and calls `redisService.deleteByPattern('rate-limit:*')` (logging and swallowing Redis errors)
- **Dependencies**: `RedisService`, `ConfigService`, `Reflector`
- **Reuses**: Existing `BucketEntry` `Map` implementation as `consumeInMemory(...)`

---

## Data Models (Redis Keys & Lua Script)

### Role Access Cache Key

- **Key**: `user:access:<id>`
- **Value (JSON)**:
```typescript
interface CachedUserAccess {
  id: string;
  role: string;
  isActive: boolean;
}
```
- **TTL**: `REDIS_ROLE_CACHE_TTL_SECONDS` seconds (`SET key value EX ttl`)
- **Validation on read**:
  - `parsed` is a non-null plain object
  - `parsed.id === expectedId`
  - `typeof parsed.role === 'string'`
  - `typeof parsed.isActive === 'boolean'`
  - No extra credential/OTP fields are ever written.

### Rate-Limit Counter Key & Atomic Lua Script

- **Key**: `rate-limit:<bucket>:<ip>`
- **Value**: decimal integer counter (`1..max`)
- **Expiry**: `PEXPIRE` set to `windowSeconds * 1000` ms
- **Lua Script**:
```lua
local key = KEYS[1]
local max = tonumber(ARGV[1])
local windowMs = tonumber(ARGV[2])

local current = tonumber(redis.call('GET', key) or '0')
if current >= max then
  local pttl = redis.call('PTTL', key)
  if pttl <= 0 then
    redis.call('PEXPIRE', key, windowMs)
    pttl = windowMs
  end
  return {0, pttl}
end

local nextCount = redis.call('INCR', key)
if nextCount == 1 or redis.call('PTTL', key) < 0 then
  redis.call('PEXPIRE', key, windowMs)
end
return {1, 0}
```
- **Result clamping (`computeRetryAfterSeconds`)**:
```typescript
function clampRetryAfter(pttlMs: number, windowSeconds: number): number {
  return Math.min(windowSeconds, Math.max(1, Math.ceil(pttlMs / 1000)));
}
```

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
| --- | --- | --- |
| Missing/invalid Redis env var at boot | `validateEnv` throws listing only offending key names | Process aborts at boot before serving traffic |
| Redis connection error event | Logged by `RedisService` `'error'` listener | Process stays alive; requests fall back |
| Redis `GET` error/timeout in `findAccessById` | Logged; falls back to PostgreSQL query | Transparent; request succeeds |
| Corrupt JSON or mismatched `id` in `user:access:<id>` | Warning logged; treated as miss; overwritten from DB | Transparent; request succeeds with authoritative DB access |
| Redis `SET` error/timeout in `findAccessById` | Logged; DB result still returned | Transparent; next request retries DB |
| Redis `DEL` error/timeout in `patch`/`remove` | Logged; DB write response returned unchanged | Write succeeds; stale cache expires within `REDIS_ROLE_CACHE_TTL_SECONDS` |
| Redis `EVAL` error/timeout in `RateLimitService.consume` | Logged; falls back to in-process `Map` limiter | Rate limiting remains enforced locally; no `500` |
| Redis `SCAN`/`DEL` error/timeout in `RateLimitService.reset` | Logged; local `Map` still cleared | Tests/callers proceed without crash |

---

## Risks & Concerns

| Concern | Location (file:line) | Impact | Mitigation |
| --- | --- | --- | --- |
| Offline `yarn add ioredis` triggering native `bcrypt` rebuild | `package.json:41` | `bcrypt` native addon could fail to rebuild offline | Install with `yarn add --offline --ignore-scripts ioredis@5.8.2` |
| Unclosed Redis sockets keeping Jest open | `src/common/redis/redis.service.ts` | E2E suite hangs after finishing | Implement `onModuleDestroy()` calling `quit()` with `disconnect()` fallback; close `app` in `afterAll` |
| Offline queue stalling requests when Redis is down | `src/common/redis/redis.service.ts` | Requests hang past SLA waiting for reconnect | Configure `enableOfflineQueue: false`, `maxRetriesPerRequest: 1`, and `commandTimeout: REDIS_COMMAND_TIMEOUT_MS` |
| Unbounded `KEYS rate-limit:*` blocking Redis | `src/common/rate-limit/rate-limit.service.ts` | Blocks single-threaded Redis or wipes unrelated keys | Use `SCAN` + `DEL` scoped strictly to `rate-limit:*` |
| `setTimeout` 32-bit overflow for huge env values | `src/config/env.ts:5` | `REDIS_COMMAND_TIMEOUT_MS` / TTL could overflow in Node/`ioredis` | Refine both keys to `<= 2_147_483_647` and `REDIS_PORT` to `<= 65_535` |
| Existing sync calls to `RateLimitService.reset()` | `test/auth.e2e-spec.ts:46`, `test/user.e2e-spec.ts:32`, `test/rate-limit.e2e-spec.ts:26` | Unawaited promise leaks state across tests | Update all e2e `beforeEach` hooks to `await ...reset()` in T9 |

---

## Tech Decisions (only non-obvious ones)

| Decision | Choice | Rationale |
| --- | --- | --- |
| Project-level rate-limit store | Redis primary with in-memory fallback (`AD-010`, supersedes `AD-005`) | Shared limits across replicas without losing throttling during Redis outages |
| Global `RedisModule` exporting `RedisService` | Single shared `ioredis` client | Avoids duplicate TCP connections and avoids circular imports with `UserModule`/`AuthModule` |
| Atomic Lua script checking `GET >= max` before `INCR` | Server-side Lua via `EVAL` | Zero race conditions across instances and bounded counter values during attacks |
| `enableOfflineQueue: false` + `maxRetriesPerRequest: 1` | Fail fast on outage | Makes DB / in-memory fallback trigger immediately instead of hanging requests |
| No negative caching for missing users | Only cache non-null `{ id, role, isActive }` | Prevents stale `null` responses after an admin creates a user |
