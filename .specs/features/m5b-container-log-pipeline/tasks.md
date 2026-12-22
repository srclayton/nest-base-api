# M5b — Container Log Pipeline Tasks

## Execution Protocol (MANDATORY -- do not skip)

Implement these tasks with the `tlc-spec-driven` skill: **activate it by name and follow its Execute flow and Critical Rules.** Do not search for skill files by filesystem path. The skill is the source of truth for the full flow (per-task cycle, sub-agent delegation, the walk, check_proofs, the Verifier and the screens sub-agent).

**If the skill cannot be activated, STOP and tell the user - do not proceed without it.**

---

**Design**: `.specs/features/m5b-container-log-pipeline/design.md`
**Status**: Approved
**Approved**: 2026-12-21 - user: "Pode iniciar, seguindo o /tlc-spec-driven . Siga a mesma premissa anterior, você é o orquestrador e deve realizar a task inteira utilizando sub-agents."
**Build**: `yarn build; yarn typecheck; yarn lint:check`
**Run unit**: `yarn test --runInBand --verbose src/config/container-pipeline.spec.ts`

---

## Test Coverage Matrix

> Generated from codebase, project guidelines, and spec - confirm before Execute. Guidelines found: `AGENTS.md`, `package.json` Jest config, `src/config/ci-workflow.spec.ts`, `.specs/STATE.md` (`AD-007`, `AD-009`, `AD-011`).

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| --- | --- | --- | --- | --- |
| Container build config (`Dockerfile`, `.dockerignore`) | unit | Multi-stage `node:22-bookworm-slim`, `yarn --frozen-lockfile`, `NODE_ENV=production`, `USER node`, `EXPOSE 3000`, `HEALTHCHECK` using `fetch` on `/health`, no `.env` `COPY`, `.dockerignore` exclusions | `src/config/container-pipeline.spec.ts` | `yarn test --runInBand` |
| Compose orchestration (`docker-compose.yml`) | unit | Valid YAML via `js-yaml`, `api`/`database`/`redis` services, `&default-logging` `json-file` rotation (`10m` / `5`), health checks, `condition: service_healthy`, named volumes (`postgres_data`, `redis_data`, `loki_data`), preserved `./docker/initdb`, zero app log-file mounts, `loki` & `alloy` behind `profiles: ["observability"]`, zero `:latest` tags | `src/config/container-pipeline.spec.ts` | `yarn test --runInBand` |
| Loki config (`docker/observability/loki-config.yml`) | unit | Valid YAML via `js-yaml`, `auth_enabled: false`, `tsdb` store, `allow_structured_metadata: true`, `compactor.retention_enabled: true`, `delete_request_store: filesystem`, default `336h`, `{category="audit"}` `2160h` | `src/config/container-pipeline.spec.ts` | `yarn test --runInBand` |
| Alloy pipeline config (`docker/observability/alloy-config.alloy`) | unit | Filters `com.example.logging=ndjson`, uses `loki.source.docker` & `stage.json`, parses `RFC3339Nano`, promotes strictly `service`, `environment`, `level`, `category` in `stage.labels` (no `request_id`, `correlation_id`, `ip`, `actor`, `actor.id`, `path`), pushes to `http://loki:3100/loki/api/v1/push` | `src/config/container-pipeline.spec.ts` | `yarn test --runInBand` |
| Documentation (`docker/observability/README.md`) | none | Build gate only (markdown runbook) | - | build |

## Gate Check Commands

> Generated from codebase - confirm before Execute.

| Gate Level | When to Use | Command |
| --- | --- | --- |
| Quick | Tasks with unit tests only | `yarn test --runInBand src/config/container-pipeline.spec.ts` |
| Full | After Compose/config validation milestone | `yarn test --runInBand && docker compose config -q && docker compose --profile observability config -q` |
| Build | Documentation-only task and final phase completion | `yarn build && yarn typecheck && yarn lint:check` |

---

## Execution Plan

Phases are ordered and run sequentially - each phase completes before the next begins, and tasks within a phase execute in order.

### Phase 1: Production Container Image

```
T1 → T2
```

### Phase 2: Compose Services & Log Rotation

```
T3
```

### Phase 3: Self-Hosted Loki & Alloy Observability Config

```
T4 → T5 → T6
```

---

## Task Breakdown

### Phase 1: Production Container Image

#### T1: Create `.dockerignore` and scaffold `container-pipeline.spec.ts`

**What**: Create `.dockerignore` excluding secrets, VCS, tests, specs, coverage, build output, and log files (while allowing `!.env.example`), and add the initial `.dockerignore` test block in `src/config/container-pipeline.spec.ts`.
**Where**: `.dockerignore`, `src/config/container-pipeline.spec.ts`
**Depends on**: None
**Reuses**: `.gitignore` exclusion patterns and `src/config/ci-workflow.spec.ts` test conventions
**Requirement**: CONT-04, CONT-15

**Done when**:

- [x] `.dockerignore` excludes `node_modules`, `dist`, `.git`, `.env`, `.env.*` (with `!.env.example`), `.specs`, `test`, `coverage`, `logs`, `*.log`, `*-debug.log*`, and `yarn-error.log*`
- [x] `src/config/container-pipeline.spec.ts` validates all required `.dockerignore` exclusions
- [x] Gate check passes: `yarn test --runInBand src/config/container-pipeline.spec.ts`
- [x] Test count: 1 test passing in `src/config/container-pipeline.spec.ts`

**Tests**: unit
**Gate**: quick

**Commit**: `chore(docker): add .dockerignore and structural test scaffold`

---

#### T2: Create multi-stage production `Dockerfile`

**What**: Create `Dockerfile` using multi-stage `node:22-bookworm-slim`, `yarn install --frozen-lockfile`, `yarn build`, production-only runtime deps, `NODE_ENV=production`, non-root `USER node`, `EXPOSE 3000`, and Node `fetch` `HEALTHCHECK` against `/health`, plus matching assertions in `src/config/container-pipeline.spec.ts`.
**Where**: `Dockerfile`, `src/config/container-pipeline.spec.ts`
**Depends on**: T1
**Reuses**: `src/health/health.controller.ts` (`GET /health`) and `src/main.ts` (`dist/main`)
**Requirement**: CONT-01, CONT-02, CONT-03, CONT-04, CONT-15

**Done when**:

- [x] Builder and runtime stages both use `node:22-bookworm-slim` with `yarn install --frozen-lockfile` and `yarn install --production --frozen-lockfile`
- [x] Runtime sets `ENV NODE_ENV=production`, copies only `dist/` (with `package.json`, `yarn.lock`, prod `node_modules`), sets `USER node`, `EXPOSE 3000`, and `CMD ["node", "dist/main"]`
- [x] `HEALTHCHECK` uses Node built-in `fetch` against `http://127.0.0.1:${PORT}/health` (default `3000`), never invokes `curl`/`wget`, and no `COPY` copies `.env`, `.env.*`, `.git`, `test`, or `.specs`
- [x] Gate check passes: `yarn test --runInBand src/config/container-pipeline.spec.ts`
- [x] Test count: 5 tests passing in `src/config/container-pipeline.spec.ts` (covers C1, C2, C3, C4, C15)

**Tests**: unit
**Gate**: quick

**Commit**: `feat(docker): add multi-stage non-root production Dockerfile`

---

### Phase 2: Compose Services & Log Rotation

#### T3: Update `docker-compose.yml` with `api`, health checks, log rotation, and observability profile

**What**: Update `docker-compose.yml` (removing obsolete `version:`), pinning `postgres:16-alpine` and `redis:7-alpine`, adding health checks and named volumes (`postgres_data`, `redis_data`, `loki_data`), keeping `./docker/initdb`, adding `&default-logging` (`json-file`, `max-size: "10m"`, `max-file: "5"`), adding `api` (no log-file volume mounts, `com.example.logging: "ndjson"`, `DB_HOST: database`, `REDIS_HOST: redis`), adding `loki` (`grafana/loki:3.3.2`) and `alloy` (`grafana/alloy:v1.5.1`) under `profiles: ["observability"]`, and adding YAML-parsed assertions via `js-yaml` in `src/config/container-pipeline.spec.ts`.
**Where**: `docker-compose.yml`, `src/config/container-pipeline.spec.ts`
**Depends on**: T2
**Reuses**: Existing `database` credentials and `./docker/initdb` mount, `postgres:16-alpine` from `.github/workflows/ci.yml`, `js-yaml` from `yarn.lock`
**Requirement**: CONT-05, CONT-06, CONT-07, CONT-08, CONT-09, CONT-10, CONT-16

**Done when**:

- [x] `api`, `database`, and `redis` use `&default-logging` (`json-file`, `max-size: "10m"`, `max-file: "5"`), `restart: unless-stopped`, health checks, and `condition: service_healthy` dependencies
- [x] `database` mounts `postgres_data` and `./docker/initdb:/docker-entrypoint-initdb.d`; `redis` mounts `redis_data`; `api` mounts zero log-file volumes
- [x] `loki` (`grafana/loki:3.3.2`, `127.0.0.1:3100:3100`, `loki_data`, `/ready` health check) and `alloy` (`grafana/alloy:v1.5.1`, `/var/run/docker.sock:ro`, depends on healthy `loki`) are gated behind `profiles: ["observability"]` with zero `:latest` image tags anywhere
- [x] `docker compose config -q && docker compose --profile observability config -q` exit `0`
- [x] Gate check passes: `yarn test --runInBand src/config/container-pipeline.spec.ts`
- [x] Test count: 12 tests passing in `src/config/container-pipeline.spec.ts` (covers C1–C10, C15, C16)

**Tests**: unit
**Gate**: quick

**Commit**: `feat(docker): add api service, log rotation, and observability profile`

---

### Phase 3: Self-Hosted Loki & Alloy Observability Config

#### T4: Create `docker/observability/loki-config.yml`

**What**: Create single-binary Grafana Loki 3.3.2 config using local `tsdb` (`schema: v13`), `allow_structured_metadata: true`, `auth_enabled: false` (documented internal/local only), `compactor.retention_enabled: true`, `delete_request_store: filesystem`, default `retention_period: 336h`, and `retention_stream` giving `{category="audit"}` `2160h`, plus YAML-parsed assertions in `src/config/container-pipeline.spec.ts`.
**Where**: `docker/observability/loki-config.yml`, `src/config/container-pipeline.spec.ts`
**Depends on**: T3
**Reuses**: `js-yaml` parser helper in `src/config/container-pipeline.spec.ts`
**Requirement**: CONT-11, CONT-17

**Done when**:

- [x] `docker/observability/loki-config.yml` parses cleanly as YAML with `auth_enabled: false`, `store: tsdb`, `schema: v13`, `allow_structured_metadata: true`, `compactor.retention_enabled: true`, `compactor.delete_request_store: filesystem`, `retention_period: 336h`, and `{category="audit"}` `2160h`
- [x] Gate check passes: `yarn test --runInBand src/config/container-pipeline.spec.ts`
- [x] Test count: 14 tests passing in `src/config/container-pipeline.spec.ts` (covers C1–C11, C15–C17)

**Tests**: unit
**Gate**: quick

**Commit**: `feat(observability): add Loki TSDB config with differentiated retention`

---

#### T5: Create `docker/observability/alloy-config.alloy`

**What**: Create Grafana Alloy v1.5.1 config discovering Docker containers labeled `com.example.logging=ndjson`, tailing via `loki.source.docker`, parsing NDJSON via `stage.json`, parsing `RFC3339Nano` UTC timestamps via `stage.timestamp`, promoting strictly `service`, `environment`, `level`, and `category` in `stage.labels`, pushing to `http://loki:3100/loki/api/v1/push`, and add Alloy assertions in `src/config/container-pipeline.spec.ts`.
**Where**: `docker/observability/alloy-config.alloy`, `src/config/container-pipeline.spec.ts`
**Depends on**: T4
**Reuses**: `com.example.logging: "ndjson"` label contract from `docker-compose.yml`
**Requirement**: CONT-12, CONT-13, CONT-18

**Done when**:

- [x] `alloy-config.alloy` filters by `com.example.logging=ndjson`, uses `loki.source.docker`, `stage.json`, `stage.timestamp` (`RFC3339Nano`), and pushes to `http://loki:3100/loki/api/v1/push`
- [x] `stage.labels` promotes only `service`, `environment`, `level`, and `category` (explicitly rejecting `request_id`, `correlation_id`, `ip`, `actor`, `actor.id`, `path`)
- [x] Gate check passes: `yarn test --runInBand src/config/container-pipeline.spec.ts`
- [x] Test count: 17 tests passing in `src/config/container-pipeline.spec.ts` (covers C1–C13, C15–C18)

**Tests**: unit
**Gate**: quick

**Commit**: `feat(observability): add Alloy NDJSON pipeline with low-cardinality labels`

---

#### T6: Create `docker/observability/README.md` and run final build gate

**What**: Write concise operator documentation in `docker/observability/README.md` covering default vs `--profile observability` commands, `auth_enabled: false` network boundary, label cardinality rules, and LogQL query examples (`category="audit"`, operational, `| json | request_id=...`).
**Where**: `docker/observability/README.md`
**Depends on**: T5
**Reuses**: Commands and LogQL labels from `docker-compose.yml`, `loki-config.yml`, and `alloy-config.alloy`
**Requirement**: CONT-14

**Done when**:

- [ ] `docker/observability/README.md` documents `docker compose --profile observability up -d`, `auth_enabled: false` internal/local restriction, and example LogQL queries for operational, audit, and `request_id` filtering via `| json`
- [ ] Gate check passes: `yarn build && yarn typecheck && yarn lint:check`
- [ ] Compose validation passes: `docker compose config -q && docker compose --profile observability config -q`

**Tests**: none
**Gate**: build

**Commit**: `docs(observability): document Compose profile and LogQL queries`

---

## Checks

**C1** - `Dockerfile` uses multi-stage `node:22-bookworm-slim` with `yarn install --frozen-lockfile`, `yarn build`, and `yarn install --production --frozen-lockfile` (CONT-01, AC 1)
Proof: run unit | ✓ container log pipeline > Dockerfile uses multi-stage node:22-bookworm-slim with frozen yarn installs

**C2** - `Dockerfile` runtime stage sets `NODE_ENV=production`, copies only `dist/`, runs as `USER node`, exposes `3000`, and starts `node dist/main` (CONT-02, AC 2)
Proof: run unit | ✓ container log pipeline > Dockerfile runtime stage runs as non-root node with NODE_ENV=production

**C3** - `Dockerfile` `HEALTHCHECK` probes `GET /health` using Node built-in `fetch` without `curl` or `wget` (CONT-03, AC 3)
Proof: run unit | ✓ container log pipeline > Dockerfile defines a Node fetch HEALTHCHECK targeting /health

**C4** - `Dockerfile` never copies secrets/specs/tests and `.dockerignore` excludes `node_modules`, `dist`, `.git`, `.env`, `.env.*` (except `.env.example`), `.specs`, `test`, `coverage`, and logs (CONT-04, AC 4)
Proof: run unit | ✓ container log pipeline > .dockerignore excludes secrets, build outputs, specs, tests, and logs

**C5** - `docker-compose.yml` defines `api` building from `.` with `env_file: .env`, `DB_HOST: database`, `REDIS_HOST: redis`, `restart: unless-stopped`, label `com.example.logging: ndjson`, and `service_healthy` dependencies on `database` and `redis` (CONT-05, AC 1)
Proof: run unit | ✓ container log pipeline > compose api service configures env overrides, label, restart, and healthy deps

**C6** - `database` (`postgres:16-alpine`) has `pg_isready`, `postgres_data`, and `./docker/initdb` mount; `redis` (`redis:7-alpine`) has `redis-cli ping` and `redis_data` (CONT-06, AC 2)
Proof: run unit | ✓ container log pipeline > compose database and redis declare health checks and persistent volumes

**C7** - `api`, `database`, and `redis` configure `json-file` log rotation with `max-size: "10m"` and `max-file: "5"` (CONT-07, AC 3)
Proof: run unit | ✓ container log pipeline > compose services configure json-file log rotation capped at 10m x 5

**C8** - `api` service mounts zero app-managed log-file volumes per `AD-011` (CONT-08, AC 4)
Proof: run unit | ✓ container log pipeline > compose api service mounts no log-file volumes

**C9** - `loki` (`grafana/loki:3.3.2`) and `alloy` (`grafana/alloy:v1.5.1`) are gated behind `profiles: ["observability"]` with rotation and zero `:latest` image tags across Compose (CONT-09, AC 1)
Proof: run unit | ✓ container log pipeline > compose observability profile pins loki and alloy with no latest tags

**C10** - `loki` mounts config read-only and `loki_data`, binds `127.0.0.1:3100:3100`, and defines a `/ready` health check (CONT-10, AC 2)
Proof: run unit | ✓ container log pipeline > compose loki binds localhost 3100 with readonly config, volume, and ready check

**C11** - `loki-config.yml` configures `auth_enabled: false`, `tsdb` (`v13`), `allow_structured_metadata: true`, `compactor.retention_enabled: true`, `delete_request_store: filesystem`, default `336h`, and `{category="audit"}` `2160h` (CONT-11, AC 3)
Proof: run unit | ✓ container log pipeline > loki config enables tsdb, structured metadata, and differentiated retention

**C12** - `alloy` depends on healthy `loki`, mounts `/var/run/docker.sock:ro` and config read-only, and discovers `com.example.logging=ndjson` containers (CONT-12, AC 4)
Proof: run unit | ✓ container log pipeline > alloy config discovers labeled containers and compose mounts docker socket readonly

**C13** - `alloy-config.alloy` tails Docker streams, parses NDJSON and `RFC3339Nano` timestamps, promotes strictly `service`, `environment`, `level`, `category` labels (never `request_id`, `correlation_id`, `ip`, `actor`, `actor.id`, `path`), and pushes to `http://loki:3100/loki/api/v1/push` (CONT-13, AC 5)
Proof: run unit | ✓ container log pipeline > alloy config promotes only low-cardinality labels and pushes to loki

**C14** - `docker/observability/README.md` documents `--profile observability`, `auth_enabled: false` network restriction, and LogQL queries including `| json` for `request_id` (CONT-14, AC 6)
Proof: `test -f docker/observability/README.md && grep -q -- '--profile observability' docker/observability/README.md && grep -q 'auth_enabled: false' docker/observability/README.md && grep -q 'category="audit"' docker/observability/README.md && grep -q '| json' docker/observability/README.md`

**C15** - `container-pipeline.spec.ts` covers `Dockerfile` and `.dockerignore` contracts cleanly (CONT-15, AC 1)
Proof: run unit | ✓ container log pipeline > Dockerfile copies no env, git, specs, or test directories

**C16** - `container-pipeline.spec.ts` parses `docker-compose.yml` with `js-yaml` and enforces Compose contracts (CONT-16, AC 2)
Proof: run unit | ✓ container log pipeline > compose config parses cleanly via js-yaml with named volumes

**C17** - `container-pipeline.spec.ts` parses `loki-config.yml` with `js-yaml` and rejects missing differentiated retention (CONT-17, AC 3)
Proof: run unit | ✓ container log pipeline > loki config configures differentiated audit retention stream rule

**C18** - `container-pipeline.spec.ts` verifies Alloy rejects high-cardinality labels inside `stage.labels` (CONT-18, AC 4)
Proof: run unit | ✓ container log pipeline > alloy stage.labels excludes request_id, correlation_id, ip, actor, and path

---

## Handoff

The feature's live state, written as it happens - a compaction gives no warning.

**Settled mid-build:** none
**Dispatched:** M5b Implementation Worker (T1–T6, base `1dc32a0`) — in progress
**Walked:** none

---

## Phase Execution Map

```
Phase 1 → Phase 2 → Phase 3

Phase 1:  T1 ------→ T2
Phase 2:  T3
Phase 3:  T4 ------→ T5 ------→ T6
```

---

## Task Granularity Check

| Task | Scope | Status |
| --- | --- | --- |
| T1: Create `.dockerignore` + spec scaffold | 1 config file + co-located test | ✅ Granular |
| T2: Create `Dockerfile` + spec assertions | 1 config file + co-located test | ✅ Granular |
| T3: Update `docker-compose.yml` + spec assertions | 1 config file + co-located test | ✅ Granular |
| T4: Create `loki-config.yml` + spec assertions | 1 config file + co-located test | ✅ Granular |
| T5: Create `alloy-config.alloy` + spec assertions | 1 config file + co-located test | ✅ Granular |
| T6: Create `docker/observability/README.md` | 1 doc file | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Task | Depends On (task body) | Diagram Shows | Status |
| --- | --- | --- | --- |
| T1 | None | Phase 1 start | ✅ Match |
| T2 | T1 | T1 → T2 | ✅ Match |
| T3 | T2 | Phase 1 → Phase 2 (T3) | ✅ Match |
| T4 | T3 | Phase 2 → Phase 3 (T4) | ✅ Match |
| T5 | T4 | T4 → T5 | ✅ Match |
| T6 | T5 | T5 → T6 | ✅ Match |

---

## Test Co-location Validation

| Task | Code Layer Created/Modified | Matrix Requires | Task Says | Status |
| --- | --- | --- | --- | --- |
| T1 | Container build config (`.dockerignore`) | unit | unit | ✅ OK |
| T2 | Container build config (`Dockerfile`) | unit | unit | ✅ OK |
| T3 | Compose orchestration (`docker-compose.yml`) | unit | unit | ✅ OK |
| T4 | Loki config (`loki-config.yml`) | unit | unit | ✅ OK |
| T5 | Alloy pipeline config (`alloy-config.alloy`) | unit | unit | ✅ OK |
| T6 | Documentation (`docker/observability/README.md`) | none | none | ✅ OK |
