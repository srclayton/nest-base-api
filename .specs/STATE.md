# STATE

## Decisions

### AD-001
- **Decision**: `nest-base-api` is the upstream template; each project forks it into a fresh history instead of sharing its commits.
- **Reason**: the code is reused across products, and a project must not inherit the base's remote or commit history.
- **Trade-off**: later base fixes are ported (manually or with `git subtree`), never merged.
- **Scope**: repository layout and release process.
- **Date**: 2026-12-07
- **Status**: active

### AD-002
- **Decision**: An admin manages users (create, delete, change role); a non-admin edits only their own `name` and `email`.
- **Reason**: closes the privilege escalation in the current code, where any authenticated user can create users and promote themselves.
- **Trade-off**: no self-registration; the first admin comes from a seed command.
- **Scope**: all user endpoints and any future admin endpoint.
- **Date**: 2026-12-07
- **Status**: active

### AD-003
- **Decision**: Schema changes are applied only through TypeORM migrations; `synchronize` stays `false`.
- **Reason**: `synchronize` rewrites the schema at boot and leaves no history, which a template reused across projects cannot afford.
- **Trade-off**: deploy gains a `migration:run` step and every entity change needs a migration.
- **Scope**: all entities.
- **Date**: 2026-12-07
- **Status**: active

### AD-004
- **Decision**: Authentication failures never reveal whether an account exists: login returns 401 `Invalid credentials` and `forgotPassword` returns 202 with a generic body.
- **Reason**: the current 404/403 split tells an attacker which usernames are valid.
- **Trade-off**: `forgotPassword` no longer returns `oneTimePasswordId` or `emailId`.
- **Scope**: `/auth/login`, `/auth/forgotPassword`.
- **Date**: 2026-12-07
- **Status**: active

### AD-005
- **Decision**: Rate limiting keeps its counters in process memory.
- **Reason**: the base runs a single instance; sharing counters needs Redis, which M3 introduces for the role cache.
- **Trade-off**: counters do not share across instances, so a second instance multiplies the effective limit.
- **Scope**: throttler configuration.
- **Date**: 2026-12-07
- **Status**: superseded by AD-010

### AD-006
- **Decision**: The database is authoritative for a user's `role` and `isActive`, read per authenticated request. From M3 the pair is cached in Redis and invalidated on role change and deactivation.
- **Reason**: the cache removes a query from the hot path without changing the source of truth; a cache miss or a Redis failure falls back to the database.
- **Trade-off**: a missed invalidation can hold a stale role for the TTL; credentials and OTPs must never be cached.
- **Scope**: the authentication guard and all authorization reads.
- **Date**: 2026-12-07
- **Status**: active

### AD-007
- **Decision**: Behaviour is proved by e2e tests against PostgreSQL; unit tests cover only pure logic.
- **Reason**: migrations, guards and throttling fail in ways mocks cannot show.
- **Trade-off**: the test suite needs Docker running and is slower.
- **Scope**: all features.
- **Date**: 2026-12-07
- **Status**: active

### AD-008
- **Decision**: Development follows a simplified git-flow: `main` holds the released state, `development` integrates, and work happens on short-lived `feature/<slug>` branches that branch from and merge back into `development`. Hotfixes branch from `main` and merge into both `main` and `development`.
- **Reason**: continuous development needs an integration line that never puts unfinished work on what is released, and short-lived branches keep each spec reviewable on its own.
- **Trade-off**: two long-lived branches and merge commits; a hotfix must be back-merged, and `main` never receives direct commits.
- **Scope**: every change in this repository.
- **Date**: 2026-12-07
- **Status**: active

### AD-009
- **Decision**: Configurable constants (TTLs, rate-limit thresholds, windows, and similar operational parameters) must be read from environment variables (`.env`) and documented in `.env.example`, never hardcoded inline.
- **Reason**: `nest-base-api` is a reusable template; forked projects need to tune timeouts, limits, and operational values per environment without editing source code.
- **Trade-off**: slightly larger `.env.example` and a config/parsing step (with validation) at boot or call site.
- **Scope**: all features and configuration constants across the repository.
- **Date**: 2026-12-21
- **Status**: active

### AD-010
- **Decision**: Rate limiting uses Redis as the primary counter store via an atomic Lua script (`rate-limit:<bucket>:<ip>`) with automatic fallback to the in-process `Map` limiter on Redis error or timeout. Supersedes `AD-005`.
- **Reason**: M3 introduces Redis for multi-instance consistency; keeping the in-process `Map` as a fallback prevents a Redis outage from turning rate-limited routes into `500` errors or disabling throttling entirely.
- **Trade-off**: during a Redis outage, replicas temporarily enforce limits independently in memory until Redis recovers; adds Lua `EVAL` and bounded command-timeout handling (`REDIS_COMMAND_TIMEOUT_MS`).
- **Scope**: `RateLimitService`, `RateLimitGuard`, and `RedisModule`.
- **Date**: 2026-12-21
- **Status**: active

### AD-011
- **Decision**: Application logs are emitted exclusively as single-line NDJSON to `stdout`/`stderr` (never written directly to app-managed files in volumes), enriched via Node `AsyncLocalStorage` with `request_id`, `correlation_id`, `service`, `environment`, `origin`, `ip` (gated by `TRUST_PROXY`), `category` (`operational`/`audit`/`business`), and PII-minimal `actor` (`{ type, id, role, auth_method }` for authenticated users; explicit `anonymous`/`system` for non-user execution — no `username`/`name`/`email`). Database logs route through a TypeORM NDJSON logger adapter, durations use monotonic `process.hrtime.bigint()`, and container persistence uses Docker log rotation plus a lightweight self-hosted Grafana Loki + Alloy Compose profile.
- **Reason**: Guarantees NDJSON integrity for log collectors, provides traceable actor/request attribution without PII leakage (LGPD), eliminates `Date.now()` negative durations, and survives container restarts/redeploys/host failures without file-rotation/multi-replica lock hazards.
- **Trade-off**: Adds a Compose observability profile (Alloy + Loki) and an adapter layer for TypeORM logs; human-friendly display names must be correlated outside standard log lines when needed.
- **Scope**: M5a (`m5a-log-integrity-and-context`), M5b (`m5b-container-log-pipeline`), and all future logging/audit emission.
- **Date**: 2026-12-21
- **Status**: active

### AD-012
- **Decision**: For feature milestones, the primary agent acts strictly as orchestrator (`tlc-spec-driven`), delegating all code, spec, test, and commit execution to specialized sub-agents and running an independent Verifier (`author != verifier`).
- **Reason**: User explicitly asked to keep this collaboration model in project memory (2026-12-22).
- **Trade-off**: Higher orchestration coordination cost in exchange for clean isolation, parallel batches, and stronger independent verification.
- **Scope**: Multi-task feature development in this repository.
- **Date**: 2026-12-22
- **Status**: active

### AD-013
- **Decision**: All new TypeORM migrations must be generated with the TypeORM CLI (`yarn migration:generate <MigrationName>` or `yarn migration:create <MigrationName>` for data-only/non-entity migrations; check drift with `yarn migration:check`), never hand-authored with sequential numbers or synthetic timestamps. Before any production fork existed, historical manual migrations `1-initial-schema.ts` through `4-add-otp-expires-at.ts` were squashed into the single CLI-generated `InitialSchema` migration (`1797945507297-InitialSchema.ts`) with redundant `@Unique(['id'])` decorators removed from `User` and `OneTimePassword` so `yarn migration:check` exits `0`.
- **Reason**: Manual sequential filenames and fake timestamps (`1700000000003`) diverge from TypeORM's schema diffing and real epoch millisecond ordering.
- **Trade-off**: Developers must run `migration:generate` against a migrated database and review the generated SQL before committing.
- **Scope**: All database schema and data migrations.
- **Date**: 2026-12-22
- **Status**: active

## Handoff

- **Current branch**: `chore/squash-initial-migration`
- **Milestones**: **M0–M6** are all `done` (see `ROADMAP.md` and `.specs/features/`).
- **Decisions**: `AD-001`–`AD-013` active (`AD-005` superseded by `AD-010`).
