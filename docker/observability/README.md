# Observability Profile (Loki + Alloy)

Optional self-hosted log pipeline for `nest-base-api` containers. The API writes single-line NDJSON strictly to `stdout`/`stderr` (`AD-011`). Docker rotates container logs locally via `json-file` (`max-size: 10m`, `max-file: 5`). Enabling the `observability` profile adds pinned Grafana Alloy (`grafana/alloy:v1.5.1`) and Grafana Loki (`grafana/loki:3.3.2`) to persist and query logs across restarts.

## Prerequisites

Copy `.env.example` to `.env` before running Compose (the `api` service loads `.env` via `env_file` and overrides `DB_HOST=database` and `REDIS_HOST=redis`).

## Commands

Start the default stack (`database`, `redis`, `api`) without Loki/Alloy:

```bash
docker compose up -d
```

Start the stack with the observability profile enabled:

```bash
docker compose --profile observability up -d
```

Stop services (preserving `postgres_data`, `redis_data`, and `loki_data` volumes):

```bash
docker compose --profile observability down
```

Check Loki readiness:

```bash
curl http://127.0.0.1:3100/ready
```

## Security & Network Boundary

- `loki-config.yml` sets `auth_enabled: false` for single-tenant local/internal network use only. Do not expose port `3100` to the public internet.
- `docker-compose.yml` binds Loki exclusively to `127.0.0.1:3100:3100`.
- `alloy` mounts `/var/run/docker.sock:ro` (read-only) solely to discover and tail containers carrying the label `com.example.logging=ndjson`. Keep the `observability` profile opt-in on trusted hosts.

## Retention Policy

- Operational logs (default): `336h` (14 days) via `limits_config.retention_period`.
- Audit logs (`{category="audit"}`): `2160h` (90 days) via `limits_config.retention_stream`.

## Label Cardinality Policy

Alloy promotes only four low-cardinality JSON fields as Loki labels in `stage.labels`:

- `service`
- `environment`
- `level`
- `category`

Docker service discovery also adds low-cardinality `container` and `compose_service` labels. High-cardinality fields (`request_id`, `correlation_id`, `ip`, `actor`, `actor.id`, `path`) are never indexed as Loki labels; filter them at query time with `| json`.

## LogQL Query Examples

All operational logs for the API service:

```logql
{compose_service="api"}
```

Audit logs (retained for 90 days):

```logql
{category="audit"}
```

Error and fatal logs in production:

```logql
{environment="production", level=~"error|fatal"}
```

Trace a specific request by `request_id` without indexing it as a label:

```logql
{compose_service="api"} | json | request_id="<request-id>"
```

Filter by HTTP path and actor via JSON parsing:

```logql
{category="audit"} | json | path="/auth/login" | actor_id="<user-id>"
```
