# nest-base-api

Reusable NestJS base API template designed to be forked into product repositories with a fresh Git history (`AD-001`).

All foundational milestones (**M0–M6**) are implemented and verified: migrations-only PostgreSQL schema, RS256 cookie auth, RBAC, enumeration-safe auth responses, OTP expiry, Redis role cache and atomic Lua rate limiting (with safe fallbacks), fail-fast `.env` validation, health checks, NDJSON structured logging with `AsyncLocalStorage` request/actor context, audit events, multi-stage Docker setup, an optional Grafana Loki + Alloy observability profile, accurate OpenAPI/Swagger documentation with contract tests, and GitHub Actions CI.

## Stack

- **Runtime**: Node.js 22, NestJS 10 on Fastify, TypeScript
- **Data**: TypeORM 0.3 + PostgreSQL (`synchronize` disabled — migrations only)
- **Cache & throttling**: Redis (`ioredis`) with PostgreSQL / in-memory fallbacks
- **Auth**: JWT (`RS256`) in httpOnly cookies, `bcrypt` password hashing, Zod validation
- **Observability**: Built-in NDJSON logger, `AsyncLocalStorage` context, optional Loki + Alloy Compose profile
- **Tooling**: Yarn 1.x (`yarn.lock`), Jest (unit + e2e with `supertest`), Swagger (`/api`), GitHub Actions

## Forking into a New Project

Each product starts from a fresh commit history instead of sharing this template's remote or commits (`AD-001`):

```bash
git clone <template-repo-url> my-service
cd my-service
rm -rf .git
git init -b main
```

Then configure your project before the first commit:

1. **Rename service identity**: update `name` in `package.json`, `SERVICE_NAME` in `.env`, and default container/database names in `docker-compose.yml` (`POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`).
2. **Generate fresh RS256 key pairs**: create separate key pairs for access and refresh tokens (never reuse keys across projects or commit `.env`):
   ```bash
   openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out access_private.pem
   openssl pkey -in access_private.pem -pubout -out access_public.pem
   openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out refresh_private.pem
   openssl pkey -in refresh_private.pem -pubout -out refresh_public.pem
   ```
3. **Configure environment variables**: copy `.env.example` to `.env` and fill every required key (startup validation aborts boot if any key is missing or invalid).
4. **Set proxy trust**: keep `TRUST_PROXY=false` in local dev; set `TRUST_PROXY=true` only when running behind a trusted reverse proxy or load balancer so client IPs are accurate for logs and rate limiting.
5. **Provision the first admin**: there is no public self-registration (`AD-002`); run `yarn seed:admin` with `ADMIN_USERNAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD`.
6. **Review CI**: `.github/workflows/ci.yml` generates ephemeral RS256 keys and runs `build`, `typecheck`, `lint:check`, `test --runInBand`, and `test:e2e --runInBand` against PostgreSQL 16 and Redis.
7. **Port future template fixes intentionally**: because histories are unlinked, pull later template fixes manually (or via `git subtree`), never via merge.

## Quickstart

### Local Development

```bash
cp .env.example .env
# Fill all required keys in .env (including RS256 keys and SMTP credentials)

yarn install --frozen-lockfile
docker compose up -d database redis
yarn migration:run

ADMIN_USERNAME=admin ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD=change-me yarn seed:admin

yarn start:dev
```

Swagger UI is served at `http://localhost:<PORT>/api`.

### Docker Compose (API + Database + Redis)

```bash
cp .env.example .env
docker compose up -d --build
```

The `api` container builds from the multi-stage `Dockerfile` (non-root `USER node`, native Node `fetch` `HEALTHCHECK` on `/health`), loads `.env`, overrides `DB_HOST=database` and `REDIS_HOST=redis`, and rotates container logs via `json-file` (`max-size: 10m`, `max-file: 5`).

### Optional Observability Profile (Grafana Loki + Alloy)

To persist and query container NDJSON logs across restarts with differentiated retention (14 days default, 90 days for `category="audit"`):

```bash
docker compose --profile observability up -d
```

See [docker/observability/README.md](docker/observability/README.md) for security boundaries, label cardinality rules, and LogQL examples.

## Environment Variables

All runtime constants live in `.env`, are documented in [.env.example](.env.example), and are validated fail-fast at boot by [src/config/env.ts](src/config/env.ts) (`AD-009`). Validation errors list offending key names without printing secret values.

| Group | Variables | Notes |
| --- | --- | --- |
| **Database** | `DB_TYPE`, `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_DATABASE`, `DB_LOGGING` | `DB_LOGGING`: `false`/`none` or comma-separated TypeORM levels (e.g. `error,warn`) |
| **App & Proxy** | `PORT`, `API_CORS_ORIGIN`, `SERVICE_NAME`, `NODE_ENV`, `TRUST_PROXY` | `NODE_ENV`: `development` \| `test` \| `production`; `TRUST_PROXY`: `true` \| `false` |
| **Redis** | `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD` *(optional)*, `REDIS_ROLE_CACHE_TTL_SECONDS`, `REDIS_COMMAND_TIMEOUT_MS` | Used for `user:access:<id>` cache and primary Lua rate-limit store |
| **Auth & Limits** | `JWT_PUBLIC_ACCESS_TOKEN`, `JWT_PRIVATE_ACCESS_TOKEN`, `JWT_PUBLIC_REFRESH_TOKEN`, `JWT_PRIVATE_REFRESH_TOKEN`, `OTP_TTL_MINUTES`, `RATE_LIMIT_GLOBAL_MAX`, `RATE_LIMIT_GLOBAL_WINDOW_SECONDS`, `LOGIN_RATE_LIMIT_MAX`, `LOGIN_RATE_LIMIT_WINDOW_SECONDS`, `FORGOT_PASSWORD_RATE_LIMIT_MAX`, `FORGOT_PASSWORD_RATE_LIMIT_WINDOW_SECONDS` | Positive safe integers required for TTLs, limits, and windows |
| **Email** | `EMAIL_FROM_NAME`, `EMAIL_FROM_ADDRESS`, `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_SECURE`, `EMAIL_USER`, `EMAIL_PASS`, `EMAIL_CCO_ADDRESS` *(optional)* | Required at boot for OTP delivery |
| **Observability** | `LOG_LEVEL`, `HEALTH_CHECK_TIMEOUT_MS` | `LOG_LEVEL`: `debug` \| `info` \| `warn` \| `error` |
| **Seed CLI only** | `ADMIN_USERNAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Validated only by `yarn seed:admin`, not required at API boot |
| **E2E tests** | `DB_TEST_DATABASE` *(optional, defaults to `esquadri_test`)* | Test harness overrides DB target before booting the app |

## API Overview

| Method & Path | Auth | Notes |
| --- | --- | --- |
| `GET /health` | Public (rate-limit exempt) | Liveness probe (`200`, `{ status: "ok", uptimeSeconds, timestamp }`) |
| `GET /health/ready` | Public (rate-limit exempt) | Readiness probe (`SELECT 1` bounded by `HEALTH_CHECK_TIMEOUT_MS`; `200` or `503`) |
| `POST /auth/login` | Public (rate-limited) | Sets httpOnly cookies; enumeration-safe `401` on invalid/missing/inactive credentials |
| `POST /auth/logout` | Cookie (`AuthGuard`) | Clears auth cookies |
| `POST /auth/refreshToken` | Refresh cookie (`AuthGuard`) | Issues a new access token cookie |
| `POST /auth/whoIAm` | Cookie (`AuthGuard`) | Returns `{ id, role }` |
| `POST /auth/forgotPassword` | Public (rate-limited) | Enumeration-safe generic `202`; creates expiring OTP (`OTP_TTL_MINUTES`) |
| `POST /auth/deleteOTP` | Cookie (`AuthGuard`) | Deactivates active OTP for caller |
| `POST /auth/changePassword` | Cookie (`AuthGuard`) | Changes password via current password or non-expired OTP |
| `POST /user` | Admin (`RolesGuard`) | Creates user (`role` enum: `user` \| `admin`, defaults to `user`) |
| `GET /user/:id` | Self or Admin | Returns user profile (no password) |
| `PATCH /user/:id` | Self (`name`/`email`) or Admin (incl. `role`) | Role changes invalidate Redis cache immediately |
| `DELETE /user/:id` | Admin (`RolesGuard`) | Soft-deletes (`isActive: false`) and invalidates Redis cache |

## Commands

| Command | Purpose |
| --- | --- |
| `yarn install --frozen-lockfile` | Install dependencies from `yarn.lock` |
| `yarn start:dev` | Run in watch mode |
| `yarn start:prod` | Run compiled output (`node dist/main`) |
| `yarn build` | Compile NestJS app to `dist/` |
| `yarn typecheck` | TypeScript check without emit |
| `yarn lint:check` | ESLint check with zero warnings allowed |
| `yarn format` | Format `src/` and `test/` with Prettier |
| `yarn test` | Run unit tests |
| `yarn test:e2e` | Run e2e tests against PostgreSQL and Redis |
| `yarn migration:run` | Apply pending TypeORM migrations |
| `yarn migration:revert` | Revert the latest TypeORM migration |
| `yarn migration:generate <Name>` | Generate a new TypeORM migration from entity diff (`AD-013`) |
| `yarn migration:create <Name>` | Create an empty TypeORM migration for data-only/non-entity changes (`AD-013`) |
| `yarn migration:check` | Check for schema drift between entities and the database (`AD-013`) |
| `yarn seed:admin` | Idempotently create the first admin user from `ADMIN_*` |

## Logging & Security Highlights

- **Single-line NDJSON only** on `stdout`/`stderr` (`AD-011`): TypeORM routes logs through `TypeOrmNdjsonLogger` so plain-text SQL never breaks log parsers.
- **Request context (`AsyncLocalStorage`)**: every log inherits `request_id`, `correlation_id`, `service`, `environment`, `origin`, `ip`, and PII-minimal `actor` (`{ type, id, role, auth_method }` — no `username`, `name`, or `email`).
- **Audit separation**: security mutations (`auth.login`, `auth.forgot_password_requested`, `auth.password_changed`, `user.created`, `user.role_changed`, `user.deleted`) emit `category: "audit"`.
- **Safe serialization**: `duration_ms` uses monotonic `process.hrtime.bigint()`, `BigInt` values serialize cleanly, 18 sensitive keys are redacted recursively, and `QueryFailedError` strips `parameters`, `detail`, and raw `driverError`.
- **No silent schema drift**: `synchronize` is always `false` (`AD-003`).

## Project Documentation

- [AGENTS.md](AGENTS.md) — repository contract, conventions, and git-flow branching rules
- [ROADMAP.md](ROADMAP.md) — milestone history (**M0–M6**) and completed milestone notes
- [.specs/STATE.md](.specs/STATE.md) — active architectural decisions (`AD-001`–`AD-013`)
- [docker/observability/README.md](docker/observability/README.md) — Loki + Alloy profile and LogQL examples
