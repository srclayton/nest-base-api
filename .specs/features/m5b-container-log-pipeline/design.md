# M5b — Container Log Pipeline Design

**Spec**: `.specs/features/m5b-container-log-pipeline/spec.md`
**Status**: Approved

---

## Architecture Overview

M5b adds a production container build and an opt-in container log pipeline around the existing NestJS API **without modifying any runtime `src/` files** (keeping complete merge isolation from M5a).

1. **Default stack (`docker compose up -d`)**: Runs `database` (`postgres:16-alpine`), `redis` (`redis:7-alpine`), and `api` (multi-stage `node:22-bookworm-slim`, non-root `node`). All three services write to Docker's `json-file` driver capped at `10m` × `5` files (`~50 MB` per container) via the shared `&default-logging` YAML anchor. Zero app-managed log-file volumes exist (`AD-011`).
2. **Observability profile (`docker compose --profile observability up -d`)**: Adds `alloy` (`grafana/alloy:v1.5.1`) and `loki` (`grafana/loki:3.3.2`). Alloy discovers only containers carrying the label `com.example.logging=ndjson` via read-only `/var/run/docker.sock:ro`, parses each line as NDJSON (`stage.json`), extracts UTC timestamps (`RFC3339Nano`), promotes **only** the four low-cardinality labels (`service`, `environment`, `level`, `category`), and pushes to Loki's internal endpoint `http://loki:3100/loki/api/v1/push`. Loki stores chunks/indexes in `tsdb` (`schema: v13`) on the `loki_data` volume and runs its compactor with differentiated retention (`336h` / 14d default, `2160h` / 90d for `{category="audit"}`).
3. **Contract tests (`src/config/container-pipeline.spec.ts`)**: Pure Jest unit tests validating every artifact structurally (parsing YAML with `js-yaml` already in `yarn.lock`).

```mermaid
flowchart LR
    subgraph Default["Default Compose stack"]
        DB["database (postgres:16-alpine)\npg_isready + postgres_data"]
        RD["redis (redis:7-alpine)\nredis-cli ping + redis_data"]
        API["api (node:22-bookworm-slim)\nUSER node, label: com.example.logging=ndjson\nHEALTHCHECK GET /health"]
        API --> DB
        API --> RD
        API -->|"stdout/stderr NDJSON"| JLOG["Docker json-file driver\nmax-size: 10m, max-file: 5"]
        DB --> JLOG
        RD --> JLOG
    end

    subgraph Obs["Compose profile: observability"]
        SOCK["/var/run/docker.sock (ro)"]
        ALLOY["alloy (grafana/alloy:v1.5.1)\ndiscovery.docker -> stage.json\nlabels: service, environment, level, category"]
        LOKI["loki (grafana/loki:3.3.2)\nTSDB v13 + compactor\ndefault 336h | audit 2160h\n127.0.0.1:3100:3100"]
        VOL["loki_data volume"]
        SOCK --> ALLOY
        JLOG -.->|"tail matching containers"| ALLOY
        ALLOY -->|"POST /loki/api/v1/push"| LOKI
        LOKI --> VOL
    end
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
| --- | --- | --- |
| Liveness endpoint | `src/health/health.controller.ts` | Target `GET /health` from `Dockerfile` `HEALTHCHECK` (returns HTTP `200`, rate-limit exempt via `@SkipRateLimit()`) |
| Entry point & port | `src/main.ts` | `CMD ["node", "dist/main"]`; listens on `PORT` (`0.0.0.0`) |
| Database init script | `docker/initdb/01-test-db.sql` | Keep `./docker/initdb:/docker-entrypoint-initdb.d` mount intact on `database` service |
| CI base versions | `.github/workflows/ci.yml` | Reuse Node 22 and `postgres:16-alpine` conventions |
| Structural config test style | `src/config/ci-workflow.spec.ts` | Match test placement (`src/config/*.spec.ts`), `readFileSync` + `join(process.cwd(), ...)` pattern |
| `js-yaml` package | `yarn.lock` (`4.1.0`, transitive dep) | Parse `docker-compose.yml` (resolving YAML anchors) and `loki-config.yml` without adding new dependencies |

### Integration Points

| System | Integration Method |
| --- | --- |
| M5a structured logger (`AD-011`) | Emits single-line NDJSON with `timestamp` (`RFC3339Nano`/ISO-8601), `service`, `environment`, `level`, `category`, and high-cardinality fields (`request_id`, `correlation_id`, `ip`, `actor`, `path`) to `stdout`/`stderr`; Alloy reads those fields via `stage.json` and indexes only the 4 low-cardinality labels |
| Local `.env` | Passed into `api` via `env_file: .env`, with `DB_HOST: database` and `REDIS_HOST: redis` overridden in `api.environment` |
| Jest & CI (`yarn test`) | `src/config/container-pipeline.spec.ts` matches `"testRegex": ".*\\.spec\\.ts$"` in `package.json` and runs automatically in CI |

---

## Components

### 1. `.dockerignore`

- **Purpose**: Keep secrets, VCS history, tests, specs, and local build artifacts out of the Docker build context.
- **Location**: `.dockerignore`
- **Excluded entries**:
  - `node_modules`, `dist`, `build`, `coverage`, `.nyc_output`
  - `.git`, `.gitignore`, `.github`
  - `.env`, `.env.*`, `!.env.example`
  - `.specs`, `test`, `*.spec.ts`
  - `logs`, `*.log`, `npm-debug.log*`, `yarn-debug.log*`, `yarn-error.log*`, `*-debug.log*`
  - `docker-compose.yml`, `docker-compose.override.yml`, `docker/observability`, `README.md`
  - `.vscode`, `.idea`, `.DS_Store`, `*.md`
- **Dependencies**: None.
- **Reuses**: Mirrors patterns in `.gitignore`.

### 2. Multi-stage `Dockerfile`

- **Purpose**: Produce a reproducible, non-root production container image for the NestJS API.
- **Location**: `Dockerfile`
- **Stages**:
  - `builder` (`FROM node:22-bookworm-slim AS builder`):
    - `WORKDIR /app`
    - `COPY package.json yarn.lock ./`
    - `RUN yarn install --frozen-lockfile`
    - `COPY tsconfig.json tsconfig.build.json nest-cli.json ./`
    - `COPY src ./src`
    - `RUN yarn build`
  - `runtime` (`FROM node:22-bookworm-slim AS runtime`):
    - `ENV NODE_ENV=production`
    - `WORKDIR /app`
    - `COPY package.json yarn.lock ./`
    - `RUN yarn install --production --frozen-lockfile && yarn cache clean`
    - `COPY --from=builder --chown=node:node /app/dist ./dist`
    - `USER node`
    - `EXPOSE 3000`
    - `HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 CMD node -e "const port = process.env.PORT || '3000'; fetch('http://127.0.0.1:' + port + '/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1));"`
    - `CMD ["node", "dist/main"]`
- **Dependencies**: `package.json`, `yarn.lock`, `tsconfig*.json`, `nest-cli.json`, `src/`.
- **Reuses**: `yarn build` (`nest build`) and `GET /health` liveness route.

### 3. `docker-compose.yml`

- **Purpose**: Orchestrate `database`, `redis`, and `api` with bounded log rotation, plus opt-in `loki` and `alloy` behind `profiles: ["observability"]`.
- **Location**: `docker-compose.yml`
- **Structure**:
  - Anchor `x-logging: &default-logging` defining `driver: json-file` and `options: { max-size: "10m", max-file: "5" }`.
  - No top-level `version:` key (obsolete in Compose v2+/v5).
  - `database`:
    - `image: postgres:16-alpine`
    - `restart: unless-stopped`
    - `ports: ["5432:5432"]`
    - `volumes: ["postgres_data:/var/lib/postgresql/data", "./docker/initdb:/docker-entrypoint-initdb.d"]`
    - `environment`: preserves `POSTGRES_USER: encurtai`, `POSTGRES_PASSWORD: encurtai`, `POSTGRES_DB: encurtai`
    - `healthcheck`: `["CMD-SHELL", "pg_isready -U $${POSTGRES_USER:-encurtai} -d $${POSTGRES_DB:-encurtai}"]`, `interval: 10s`, `timeout: 5s`, `retries: 5`
    - `logging: *default-logging`
  - `redis`:
    - `image: redis:7-alpine`
    - `restart: unless-stopped`
    - `ports: ["6379:6379"]`
    - `volumes: ["redis_data:/data"]`
    - `healthcheck`: `["CMD", "redis-cli", "ping"]`, `interval: 10s`, `timeout: 5s`, `retries: 5`
    - `logging: *default-logging`
  - `api`:
    - `build: { context: ., dockerfile: Dockerfile }`
    - `restart: unless-stopped`
    - `env_file: [".env"]`
    - `environment`: `{ DB_HOST: database, REDIS_HOST: redis }`
    - `ports: ["${PORT:-3000}:3000"]`
    - `depends_on`: `database` (`condition: service_healthy`), `redis` (`condition: service_healthy`)
    - `labels`: `{ com.example.logging: "ndjson" }`
    - `logging: *default-logging`
    - Zero volume mounts (strict `AD-011` stdout/stderr-only compliance)
  - `loki`:
    - `profiles: ["observability"]`
    - `image: grafana/loki:3.3.2`
    - `restart: unless-stopped`
    - `command: ["-config.file=/etc/loki/loki-config.yml"]`
    - `ports: ["127.0.0.1:3100:3100"]`
    - `volumes: ["./docker/observability/loki-config.yml:/etc/loki/loki-config.yml:ro", "loki_data:/loki"]`
    - `healthcheck`: `["CMD-SHELL", "wget -q --spider http://127.0.0.1:3100/ready || exit 1"]`, `interval: 10s`, `timeout: 5s`, `retries: 10`, `start_period: 15s`
    - `logging: *default-logging`
  - `alloy`:
    - `profiles: ["observability"]`
    - `image: grafana/alloy:v1.5.1`
    - `restart: unless-stopped`
    - `command: ["run", "--storage.path=/var/lib/alloy/data", "/etc/alloy/config.alloy"]`
    - `volumes: ["/var/run/docker.sock:/var/run/docker.sock:ro", "./docker/observability/alloy-config.alloy:/etc/alloy/config.alloy:ro"]`
    - `depends_on`: `loki` (`condition: service_healthy`)
    - `logging: *default-logging`
  - Named `volumes`: `postgres_data`, `redis_data`, `loki_data`.
- **Note on `api` health check**: Inherits directly from the `Dockerfile` `HEALTHCHECK` (no redundant override needed in Compose).
- **Reuses**: Existing `database` credentials and `./docker/initdb` mount.

### 4. `docker/observability/loki-config.yml`

- **Purpose**: Configure single-binary local Grafana Loki 3.3.2 with `tsdb` storage, structured metadata, and differentiated retention.
- **Location**: `docker/observability/loki-config.yml`
- **Key settings**:
  - `auth_enabled: false` (comment noting local/internal network only)
  - `server.http_listen_port: 3100`
  - `common`: `path_prefix: /loki`, `storage.filesystem.{chunks_directory, rules_directory}`, `replication_factor: 1`, `ring.{instance_addr: 127.0.0.1, kvstore.store: inmemory}`
  - `schema_config.configs[0]`: `from: "2024-01-01"`, `store: tsdb`, `object_store: filesystem`, `schema: v13`, `index: { prefix: index_, period: 24h }`
  - `limits_config`:
    - `allow_structured_metadata: true`
    - `retention_period: 336h` (14d operational default)
    - `retention_stream`: `[{ selector: '{category="audit"}', priority: 1, period: 2160h }]` (90d audit)
  - `compactor`:
    - `working_directory: /loki/compactor`
    - `compaction_interval: 10m`
    - `retention_enabled: true`
    - `retention_delete_delay: 2h`
    - `delete_request_store: filesystem`

### 5. `docker/observability/alloy-config.alloy`

- **Purpose**: Discover labeled Docker containers, tail their `json-file` streams, parse NDJSON, extract UTC timestamps, enforce low-cardinality labels, and push to Loki.
- **Location**: `docker/observability/alloy-config.alloy`
- **Pipeline stages**:
  1. `discovery.docker "containers"` reading `unix:///var/run/docker.sock`.
  2. `discovery.relabel "ndjson_logs"`:
     - Keep only targets where `__meta_docker_container_label_com_example_logging` matches `ndjson`.
     - Map `__meta_docker_container_name` (stripping leading `/`) → `container`.
     - Map `__meta_docker_container_label_com_docker_compose_service` → `compose_service`.
  3. `loki.source.docker "default"` forwarding to `loki.process.ndjson.receiver`.
  4. `loki.process "ndjson"`:
     - `stage.json` extracting `timestamp`, `service`, `environment`, `level`, `category`.
     - `stage.labels` promoting **only** `service`, `environment`, `level`, `category`.
     - `stage.timestamp` parsing `source = "timestamp"` with `format = "RFC3339Nano"`.
     - Forwarding to `loki.write.local.receiver`.
  5. `loki.write "local"` pushing to `http://loki:3100/loki/api/v1/push`.

### 6. `docker/observability/README.md`

- **Purpose**: Provide concise operator runbook for starting the default vs observability Compose profiles, network security note, and example LogQL queries.
- **Location**: `docker/observability/README.md`
- **Contents**:
  - Default start (`docker compose up -d`) vs observability profile (`docker compose --profile observability up -d`) and teardown commands.
  - Note that `auth_enabled: false` is for internal/local networks only (`127.0.0.1:3100`).
  - Example LogQL queries: operational logs, audit logs (`{category="audit"}`), errors (`{level="error"}`), and trace filtering via `| json | request_id="<id>"`.
  - Note on label cardinality policy (why `request_id`, `correlation_id`, `ip`, `actor`, `path` are queried via `| json` and never indexed as Loki labels).

### 7. `src/config/container-pipeline.spec.ts`

- **Purpose**: Enforce structural invariants for `.dockerignore`, `Dockerfile`, `docker-compose.yml`, `loki-config.yml`, and `alloy-config.alloy` in `yarn test`.
- **Location**: `src/config/container-pipeline.spec.ts`
- **Dependencies**: Node built-ins (`fs`, `path`) and transitive `js-yaml` (`require('js-yaml')` with local `safeLoad` type and inline ESLint disable for `@typescript-eslint/no-var-requires` only on that import line).
- **Reuses**: Pattern from `src/config/ci-workflow.spec.ts`.

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
| --- | --- | --- |
| API process crashes or `/health` returns non-2xx | `HEALTHCHECK` exits `1`; Docker marks container `unhealthy`; `restart: unless-stopped` restarts crashed processes | Orchestrator avoids routing traffic to unhealthy containers |
| `database` or `redis` still booting when `api` starts | `depends_on` with `condition: service_healthy` delays `api` start | Eliminates boot-loop failures against unready DB/Redis |
| High-volume container log burst | `json-file` driver rotates at `10m` keeping `5` files (`~50 MB` max per container) | Host disk stays bounded |
| Non-JSON line emitted during crash or early boot | Alloy `stage.json` skips missing field extraction while forwarding the raw log line | Crash stack traces are preserved in Loki |
| `loki` not ready when `alloy` starts | `alloy.depends_on.loki.condition: service_healthy` waits for `/ready` | Avoids initial dropped-batch errors |
| Drift in container/observability config files | `src/config/container-pipeline.spec.ts` fails `yarn test` in CI | Caught before merge |

---

## Risks & Concerns

| Concern | Location | Impact | Mitigation |
| --- | --- | --- | --- |
| `grafana/loki:3.3.2` image tooling for `healthcheck` | `docker-compose.yml` (`loki.healthcheck`) | If the pinned Loki image variant lacks `wget`, Docker would mark `loki` unhealthy and block `alloy` startup | Standard `grafana/loki:3.3.2` is minimal/Alpine-based; flag for live verification if Docker pulls are run during Execute or smoke testing |
| `alloy` mounts `/var/run/docker.sock:ro` | `docker-compose.yml` (`alloy.volumes`) | Docker socket access confers high read visibility into host containers | Mount read-only (`:ro`), gate `alloy` behind opt-in `profiles: ["observability"]`, and document the trust boundary in `docker/observability/README.md` |
| `loki` runs with `auth_enabled: false` | `docker/observability/loki-config.yml` | Anyone reaching port `3100` can query/push logs | Bind host port to `127.0.0.1:3100:3100` and document internal/local network restriction in `README.md` |
| `js-yaml` is a transitive dependency (not direct in `package.json`) | `src/config/container-pipeline.spec.ts` | A future lockfile upgrade removing `js-yaml` could break the unit test | `js-yaml` is depended on by both `@nestjs/swagger` and `eslint` in `yarn.lock`; if ever removed, switch to a direct devDependency at that time |
| `api` service `env_file: .env` fails if `.env` is missing | `docker-compose.yml` (`api.env_file`) | Developers running `docker compose up` without copying `.env.example` get a Compose error | Existing `AGENTS.md` already instructs copying `.env.example` to `.env`; `README.md` repeats this prerequisite |

---

## Tech Decisions (only non-obvious ones)

| Decision | Choice | Rationale |
| --- | --- | --- |
| Node runtime base image | `node:22-bookworm-slim` (instead of `node:22-alpine`) | Matches Node 22 in CI and uses glibc so `bcrypt@5.1.1` prebuilt binaries load without needing `python3`/`make`/`g++` in the image |
| YAML parsing in tests | `js-yaml` via `require('js-yaml')` | Resolves Compose YAML anchors (`&default-logging` / `*default-logging`) accurately with zero new npm dependencies and zero dependency on host Python packages |
| Health check probe tool | Node built-in `fetch` | Avoids installing `curl` or `wget` in the minimal runtime image |
| Container discovery filter | Label `com.example.logging=ndjson` | Decouples Alloy ingestion from container naming and avoids parsing plain-text Postgres/Redis logs as NDJSON |
| Log retention policy | `336h` (14d) default, `2160h` (90d) for `{category="audit"}` | Balances disk usage against audit trail longevity (`AD-011`) |
| Decoupling from M5a | Zero edits to runtime `src/` files | Allows parallel branches `feature/m5a-log-integrity-and-context` and `feature/m5b-container-log-pipeline` to merge cleanly |
