# M5b — Container Log Pipeline Specification

**Approved**: 2026-12-21 - user: "Pode iniciar, seguindo o /tlc-spec-driven . Siga a mesma premissa anterior, você é o orquestrador e deve realizar a task inteira utilizando sub-agents."

## Problem Statement

Running `nest-base-api` in containers today has no production `Dockerfile`, no `api` service or health checks in `docker-compose.yml`, no Docker log rotation (risking host disk exhaustion), and no lightweight self-hosted collector/store to persist and query structured NDJSON logs across container restarts and redeploys. M5b completes the container log pipeline defined in `ROADMAP.md` and `AD-011` while keeping zero edits to application `src/` runtime files so it merges cleanly alongside M5a.

## Goals

- [ ] Ship a multi-stage, non-root production `Dockerfile` on `node:22-bookworm-slim` with a built-in Node `fetch` `HEALTHCHECK` against `GET /health` and a strict `.dockerignore`.
- [ ] Extend `docker-compose.yml` with an `api` service, `database` and `redis` health checks and persistent named volumes, pinned image tags (zero `:latest`), and `json-file` log rotation (`max-size: "10m"`, `max-file: "5"`) via a shared YAML anchor.
- [ ] Provide an opt-in `profiles: ["observability"]` stack running pinned `grafana/loki:3.3.2` and `grafana/alloy:v1.5.1` that tails container NDJSON streams, promotes strictly low-cardinality labels (`service`, `environment`, `level`, `category`), and applies differentiated retention (`2160h` / 90d for `audit` vs `336h` / 14d operational default).
- [ ] Guard all container and observability contracts with structural Jest unit tests in `src/config/container-pipeline.spec.ts` using zero new npm dependencies.

## Out of Scope

| Feature | Reason |
| --- | --- |
| Application logger, `AsyncLocalStorage`, Fastify hooks, TypeORM logger adapter, or `src/config/env.ts` changes | Owned by M5a (`feature/m5a-log-integrity-and-context`); keeping M5b decoupled prevents merge conflicts |
| Grafana UI dashboard provisioning or Alertmanager/Prometheus metrics stack | Beyond M5b scope; forks may attach Grafana directly to the `loki` datasource when needed |
| Cloud SaaS log exporters (Datadog, CloudWatch, GCP Logging) or multi-node Loki clusters | Deployment-specific; single-binary local Loki is the template baseline |
| App-managed rotating log files written to mounted volumes | Explicitly forbidden by `AD-011`; the API writes exclusively to `stdout`/`stderr` |
| Automatic `docker build`/push or container registry publishing in `.github/workflows/ci.yml` | Not part of M5b; CI continues running existing build/typecheck/lint/unit/e2e jobs |
| New npm dependencies in `package.json` / `yarn.lock` | Structural tests reuse `js-yaml` already resolved in `yarn.lock` |
| Modifying `src/main.ts`, `src/app.module.ts`, `src/auth/*`, `src/common/logging/*`, or `src/database/data-source.ts` | Zero overlap with M5a runtime edits |

---

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Requirement ID prefix | `CONT-01` through `CONT-18` | Distinct from M4 (`OPS-*`) and M5a IDs so parallel branches merge without collisions | y |
| Base container image | `node:22-bookworm-slim` for both builder and runtime stages | Matches Node 22 in CI (`.github/workflows/ci.yml`) and uses glibc so native `bcrypt` prebuilt binaries load without musl/Alpine build failures | y |
| `PORT` default in container | `3000` (with `${PORT:-3000}` in `HEALTHCHECK` and Compose port mapping) | Matches `.env.example` example and `src/main.ts` listening on `configService.getOrThrow<number>('PORT')` on `0.0.0.0` | y |
| Pinned database & cache tags | `postgres:16-alpine` and `redis:7-alpine` | Eliminates `:latest` and matches `.github/workflows/ci.yml` PostgreSQL 16; `docker-compose.yml` previously had no persistent volume | y |
| Existing `docker-compose.override.yml` | Absent from repo (gitignored in `.gitignore`) | Verified on disk; local overrides remain untouched and gitignored | y |
| Compose `version:` attribute | Removed | Deprecated/obsolete in Docker Compose v2+/v5 (installed locally: v5.0.0) | default |
| Intra-compose service hosts | `api` sets `DB_HOST: database` and `REDIS_HOST: redis` in `environment:` overriding `env_file: .env` | Developer `.env` files point to `localhost` for host runs; overrides let `docker compose up` work without editing `.env` | default |
| Docker log discovery label | `com.example.logging: "ndjson"` on `api` service, matched in `alloy-config.alloy` | Explicit opt-in avoids ingesting plain-text Postgres/Redis startup logs as NDJSON | y |
| Pinned observability images | `grafana/loki:3.3.2` and `grafana/alloy:v1.5.1` | Reproducible pinned tags specified for M5b; avoids silent breaking upgrades | y |
| Loki retention durations | Default operational `336h` (14 days); `{category="audit"}` `2160h` (90 days) | Differentiated retention balancing disk footprint and audit traceability (`AD-011`) | y |
| Loki authentication mode | `auth_enabled: false`, host port bound to `127.0.0.1:3100:3100` | Single-tenant internal/local network profile only; documented explicitly in `docker/observability/README.md` | y |
| Loki API cardinality guard | Promote only `service`, `environment`, `level`, `category` via `stage.labels` (plus low-cardinality `container` / `compose_service` from Docker discovery) | Prevents high-cardinality index explosion; `request_id`, `correlation_id`, `ip`, `actor`, and `path` remain JSON line fields queried via `| json` | y |
| YAML parser for structural tests | `require('js-yaml')` (already in `yarn.lock` at `4.1.0` via transitive deps) with a minimal local TypeScript interface | Parses real YAML (including anchors/aliases) with zero changes to `package.json` or `yarn.lock` and works on CI without Python PyYAML | default |
| `docker-compose.yml` Compose project name / volume names | Named volumes `postgres_data`, `redis_data`, `loki_data` | Ensures DB, Redis, and Loki survive container recreation; preserves `./docker/initdb:/docker-entrypoint-initdb.d` | y |

**Open questions:** none - all resolved or logged above.

---

## Implicit-Requirement Dimensions Sweep

| Dimension | Coverage |
| --- | --- |
| Input validation & bounds | `CONT-04` (`.dockerignore` & no secret COPY), `CONT-07` (`max-size: "10m"`, `max-file: "5"` bounded disk), `CONT-13` (strict 4-label cardinality cap in Alloy) |
| Failure / partial-failure states | `CONT-03` (`Dockerfile` `HEALTHCHECK` exits `1` on fetch error or non-2xx), `CONT-05` & `CONT-12` (`condition: service_healthy` startup ordering), `CONT-05` (`restart: unless-stopped`) |
| Idempotency / retry / duplicate handling | N/A because container configuration is declarative and Alloy persists positions internally in its container state; no API endpoints are added |
| Auth boundaries & rate limits | `CONT-02` (non-root `USER node`), `CONT-10` (Loki bound to `127.0.0.1:3100:3100`), `CONT-11` & `CONT-14` (`auth_enabled: false` restricted to internal/local network), `CONT-12` (read-only `/var/run/docker.sock:ro` and config mounts) |
| Concurrency / ordering | `CONT-05` (`api` waits for healthy `database` and `redis`), `CONT-12` (`alloy` waits for healthy `loki`) |
| Data lifecycle / expiry | `CONT-06` (persistent `postgres_data` and `redis_data` volumes), `CONT-07` (Docker log rotation caps per container), `CONT-11` (Loki `336h` operational / `2160h` audit retention via compactor) |
| Observability | `CONT-08` (stdout/stderr only per `AD-011`), `CONT-11`–`CONT-14` (Loki + Alloy NDJSON ingestion, `RFC3339Nano` timestamps, LogQL guide) |
| External-dependency failure | `CONT-03` (Node `fetch` `.catch(() => process.exit(1))` handles refused connections), `CONT-05` & `CONT-12` (health checks gate dependent service startup) |
| State-transition integrity | N/A because M5b introduces no domain entities or state machines |

---

## User Stories

### P1: Multi-stage Production Container Image ⭐ MVP

**User Story**: As a platform operator, I want a minimal, non-root, multi-stage `Dockerfile` with a built-in health check and `.dockerignore`, so that the API builds reproducibly without leaking secrets or dev tooling into production images.

**Why P1**: Foundational artifact required to run `nest-base-api` in containers and build the Compose `api` service.

**Acceptance Criteria**:

1. The `Dockerfile` SHALL use a multi-stage build based on `node:22-bookworm-slim` for both builder and runtime stages, installing builder dependencies with `yarn install --frozen-lockfile`, compiling via `yarn build`, and installing runtime dependencies with `yarn install --production --frozen-lockfile`. <!-- ubiquitous -->
2. The `Dockerfile` runtime stage SHALL set `ENV NODE_ENV=production`, copy only `dist/` (alongside `package.json`, `yarn.lock`, and production `node_modules`), run as non-root `USER node`, declare `EXPOSE 3000`, and start via `CMD ["node", "dist/main"]`. <!-- ubiquitous -->
3. WHEN Docker evaluates container health THEN the `Dockerfile` `HEALTHCHECK` SHALL invoke Node.js built-in `fetch` against `http://127.0.0.1:${PORT}/health` (defaulting `PORT` to `3000`), exiting `0` only on HTTP 2xx and `1` otherwise, without requiring `curl` or `wget`. <!-- event-driven -->
4. The `Dockerfile` SHALL NOT copy `.env`, `.env.*`, `.git`, `test`, or `.specs`, and `.dockerignore` SHALL exclude `node_modules`, `dist`, `.git`, `.env`, `.env.*` (allowing `!.env.example`), `.specs`, `test`, `coverage`, `logs`, `*.log`, `*-debug.log*`, and `yarn-error.log*`. <!-- ubiquitous -->

**Independent Test**: Inspect `Dockerfile` and `.dockerignore` via `src/config/container-pipeline.spec.ts` assertions covering stage separation, non-root user, health check command, and excluded build-context entries.

---

### P1: Compose API Service, Health Checks & Log Rotation ⭐ MVP

**User Story**: As a platform operator, I want `docker-compose.yml` to run the `api`, `database`, and `redis` services with health checks, persistent storage, and bounded `json-file` log rotation, so that containers start in order, keep state across restarts, and never exhaust host disk space with logs.

**Why P1**: Satisfies `AD-011` container log rotation and provides the single-command local/container runtime stack.

**Acceptance Criteria**:

1. WHEN operators start the default Compose stack THEN `docker-compose.yml` SHALL define an `api` service building from `.`, reading `.env` via `env_file`, overriding `DB_HOST: database` and `REDIS_HOST: redis`, publishing `${PORT:-3000}:3000`, setting `restart: unless-stopped`, adding label `com.example.logging: "ndjson"`, and depending on `database` and `redis` with `condition: service_healthy`. <!-- event-driven -->
2. The `docker-compose.yml` `database` service (`postgres:16-alpine`) SHALL declare a `pg_isready` health check, mount persistent named volume `postgres_data`, and keep `./docker/initdb:/docker-entrypoint-initdb.d`; the `redis` service (`redis:7-alpine`) SHALL declare a `redis-cli ping` health check and mount persistent named volume `redis_data`. <!-- ubiquitous -->
3. The `api`, `database`, and `redis` services SHALL configure Docker logging via YAML anchor `&default-logging` using `driver: json-file` with `max-size: "10m"` and `max-file: "5"`. <!-- ubiquitous -->
4. The `api` service SHALL NOT mount any app-managed log-file volume, preserving `AD-011` stdout/stderr-only emission. <!-- ubiquitous -->

**Independent Test**: Run `docker compose config` and the Compose section of `src/config/container-pipeline.spec.ts` to verify parsed YAML structure, anchors, health checks, dependencies, volumes, and absence of log mounts.

---

### P1: Optional Self-Hosted Loki + Alloy Observability Profile ⭐ MVP

**User Story**: As an operator running the API in containers, I want an opt-in Compose profile (`observability`) with pinned Grafana Loki and Alloy services, so that NDJSON logs persist across restarts with differentiated audit retention and safe low-cardinality labels without forcing observability overhead on basic development runs.

**Why P1**: Completes the M5b exit criteria in `ROADMAP.md` and `AD-011`.

**Acceptance Criteria**:

1. WHERE the `observability` Compose profile is enabled THEN `docker-compose.yml` SHALL start `loki` (`grafana/loki:3.3.2`) and `alloy` (`grafana/alloy:v1.5.1`) with `&default-logging` rotation, and no service in `docker-compose.yml` SHALL use a `:latest` image tag. <!-- optional-feature -->
2. The `loki` service SHALL mount `./docker/observability/loki-config.yml` read-only, mount persistent named volume `loki_data`, bind host port `127.0.0.1:3100:3100`, and define a readiness health check targeting `http://127.0.0.1:3100/ready`. <!-- ubiquitous -->
3. The `docker/observability/loki-config.yml` configuration SHALL set `auth_enabled: false`, use single-binary `tsdb` (`schema: v13`) with `filesystem` storage, enable `limits_config.allow_structured_metadata: true`, configure `compactor.retention_enabled: true` with `compactor.delete_request_store: filesystem`, set default `limits_config.retention_period: 336h`, and define a `limits_config.retention_stream` rule giving `{category="audit"}` `2160h`. <!-- ubiquitous -->
4. WHEN `alloy` starts THEN it SHALL wait for `loki` with `condition: service_healthy`, mount `/var/run/docker.sock:ro` and `./docker/observability/alloy-config.alloy:ro`, and discover Docker containers filtered to label `com.example.logging=ndjson`. <!-- event-driven -->
5. WHEN `alloy` processes a container log line THEN `docker/observability/alloy-config.alloy` SHALL tail via `loki.source.docker`, parse single-line NDJSON via `stage.json`, parse UTC timestamps via `stage.timestamp` (`RFC3339Nano`), promote strictly `service`, `environment`, `level`, and `category` inside `stage.labels` (never `request_id`, `correlation_id`, `ip`, `actor`, `actor.id`, or `path`), and push to `http://loki:3100/loki/api/v1/push`. <!-- event-driven -->
6. The `docker/observability/README.md` guide SHALL document starting the stack with `docker compose --profile observability up -d`, the internal/local network constraint for `auth_enabled: false`, and example LogQL queries for operational logs, audit logs, and `request_id` filtering using `| json`. <!-- ubiquitous -->

**Independent Test**: Run `docker compose --profile observability config` and execute the Loki, Alloy, and profile assertions in `src/config/container-pipeline.spec.ts`.

---

### P1: Structural Contract Tests ⭐ MVP

**User Story**: As a maintainer, I want Jest unit tests validating the container and observability configs, so that accidental regressions (such as running as root, removing log rotation, or promoting high-cardinality Loki labels) fail CI immediately.

**Why P1**: Matches the existing `src/config/ci-workflow.spec.ts` convention and guarantees config invariants stay enforced by `yarn test`.

**Acceptance Criteria**:

1. WHEN `yarn test` executes `src/config/container-pipeline.spec.ts` THEN it SHALL assert `Dockerfile` (multi-stage, `node:22-bookworm-slim`, `yarn install --frozen-lockfile`, `yarn install --production --frozen-lockfile`, `NODE_ENV=production`, `USER node`, `EXPOSE 3000`, `HEALTHCHECK` using `fetch` on `/health`, no `.env` `COPY`) and `.dockerignore` (excludes `node_modules`, `dist`, `.git`, `.env`, `.env.*`, `.specs`, `test`, `coverage`, `logs`, `*.log`). <!-- event-driven -->
2. WHEN `yarn test` executes `src/config/container-pipeline.spec.ts` THEN it SHALL parse `docker-compose.yml` with `js-yaml` and assert `api`, `database`, and `redis` services, `json-file` rotation (`max-size: "10m"`, `max-file: "5"`), health checks, `condition: service_healthy` dependencies, named volumes (`postgres_data`, `redis_data`, `loki_data`), preserved `./docker/initdb` mount, zero app log-file mounts, `loki` and `alloy` gated behind `profiles: ["observability"]`, and zero `:latest` image tags. <!-- event-driven -->
3. WHEN `yarn test` executes `src/config/container-pipeline.spec.ts` THEN it SHALL parse `docker/observability/loki-config.yml` with `js-yaml` and assert `auth_enabled: false`, `store: tsdb`, `allow_structured_metadata: true`, `compactor.retention_enabled: true`, `compactor.delete_request_store: filesystem`, `limits_config.retention_period` equal to `336h`, and a `retention_stream` entry selecting `{category="audit"}` with `period: 2160h`. <!-- event-driven -->
4. WHEN `yarn test` executes `src/config/container-pipeline.spec.ts` THEN it SHALL assert `docker/observability/alloy-config.alloy` filters by `com.example.logging=ndjson`, uses `loki.source.docker`, `stage.json`, and `stage.timestamp` (`RFC3339Nano`), promotes only `service`, `environment`, `level`, and `category` in `stage.labels` (rejecting `request_id`, `correlation_id`, `ip`, `actor`, `actor.id`, and `path` inside `stage.labels`), and pushes to `http://loki:3100/loki/api/v1/push`. <!-- event-driven -->

**Independent Test**: Run `yarn test --runInBand src/config/container-pipeline.spec.ts` and verify all assertions pass.

---

## Edge Cases

- IF a container log line emitted by the API is malformed non-JSON text THEN `alloy-config.alloy` `stage.json` SHALL NOT drop the line (default Loki/Alloy behavior keeps the raw line while skipping missing extracted fields) so crash/startup traces remain inspectable.
- IF `PORT` is unset inside the container during `HEALTHCHECK` evaluation THEN the Node `fetch` probe SHALL fall back to port `3000`.
- IF a developer runs `docker compose up -d` without `--profile observability` THEN `loki` and `alloy` SHALL NOT start and `api` SHALL still boot and log normally to Docker `json-file`.
- IF a developer's `.env` defines `DB_HOST=localhost` and `REDIS_HOST=localhost` THEN Compose `api.environment` overrides (`DB_HOST: database`, `REDIS_HOST: redis`) SHALL ensure the containerized API connects to the Compose services rather than its own loopback interface.
- IF a new service is added to `docker-compose.yml` with an unpinned `:latest` tag THEN `src/config/container-pipeline.spec.ts` SHALL fail.
- IF someone adds `request_id`, `correlation_id`, `ip`, `actor`, or `path` to `stage.labels` in `docker/observability/alloy-config.alloy` THEN `src/config/container-pipeline.spec.ts` SHALL fail.

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| CONT-01 | P1: Multi-stage Production Container Image | Phase 1 | Pending |
| CONT-02 | P1: Multi-stage Production Container Image | Phase 1 | Pending |
| CONT-03 | P1: Multi-stage Production Container Image | Phase 1 | Pending |
| CONT-04 | P1: Multi-stage Production Container Image | Phase 1 | Pending |
| CONT-05 | P1: Compose API Service, Health Checks & Log Rotation | Phase 2 | Pending |
| CONT-06 | P1: Compose API Service, Health Checks & Log Rotation | Phase 2 | Pending |
| CONT-07 | P1: Compose API Service, Health Checks & Log Rotation | Phase 2 | Pending |
| CONT-08 | P1: Compose API Service, Health Checks & Log Rotation | Phase 2 | Pending |
| CONT-09 | P1: Optional Self-Hosted Loki + Alloy Observability Profile | Phase 2 | Pending |
| CONT-10 | P1: Optional Self-Hosted Loki + Alloy Observability Profile | Phase 2 | Pending |
| CONT-11 | P1: Optional Self-Hosted Loki + Alloy Observability Profile | Phase 3 | Pending |
| CONT-12 | P1: Optional Self-Hosted Loki + Alloy Observability Profile | Phase 3 | Pending |
| CONT-13 | P1: Optional Self-Hosted Loki + Alloy Observability Profile | Phase 3 | Pending |
| CONT-14 | P1: Optional Self-Hosted Loki + Alloy Observability Profile | Phase 3 | Pending |
| CONT-15 | P1: Structural Contract Tests | Phase 1 | Pending |
| CONT-16 | P1: Structural Contract Tests | Phase 2 | Pending |
| CONT-17 | P1: Structural Contract Tests | Phase 3 | Pending |
| CONT-18 | P1: Structural Contract Tests | Phase 3 | Pending |

**Coverage:** 18 total, 18 mapped to tasks, 0 unmapped

---

## Sources

- `ROADMAP.md` — M5b milestone scope and trigger
- `.specs/STATE.md` — `AD-009` (env configuration), `AD-011` (stdout/stderr NDJSON, Docker log rotation, Loki + Alloy profile)
- `docker-compose.yml` — existing `database` and `redis` service layout and `./docker/initdb` mount
- `.github/workflows/ci.yml` — Node 22 and `postgres:16-alpine` version conventions
- `src/health/health.controller.ts` — `GET /health` liveness route
- `src/main.ts` — `PORT` listener on `0.0.0.0` and `dist/main` entry point
- `src/config/ci-workflow.spec.ts` — existing structural config test pattern

---

## Success Criteria

- [ ] `yarn test --runInBand src/config/container-pipeline.spec.ts` passes covering all 18 `CONT-*` requirements.
- [ ] `docker compose config` and `docker compose --profile observability config` exit `0` with no YAML or interpolation errors.
- [ ] `yarn build && yarn typecheck && yarn lint:check && yarn test --runInBand` exits `0`.
- [ ] Zero changes outside container/observability artifacts, `src/config/container-pipeline.spec.ts`, and `.specs/features/m5b-container-log-pipeline/`.
