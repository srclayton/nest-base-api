# m5b-container-log-pipeline verification

**Verdict**: PASS (all round 1 findings closed in dea9def)
**Proofs**: `proofs.md` at e835841
**Verifier**: independent sub-agent (author != verifier)

## Checks

| Check | Test | Holds |
| --- | --- | --- |
| C1 | `src/config/container-pipeline.spec.ts` `container log pipeline > Dockerfile uses multi-stage node:22-bookworm-slim with frozen yarn installs` | yes |
| C2 | `src/config/container-pipeline.spec.ts` `container log pipeline > Dockerfile runtime stage runs as non-root node with NODE_ENV=production` | yes - closed in dea9def |
| C3 | `src/config/container-pipeline.spec.ts` `container log pipeline > Dockerfile defines a Node fetch HEALTHCHECK targeting /health` | yes |
| C4 | `src/config/container-pipeline.spec.ts` `container log pipeline > .dockerignore excludes secrets, build outputs, specs, tests, and logs` | yes - closed in dea9def |
| C5 | `src/config/container-pipeline.spec.ts` `container log pipeline > compose api service configures env overrides, label, restart, and healthy deps` | yes |
| C6 | `src/config/container-pipeline.spec.ts` `container log pipeline > compose database and redis declare health checks and persistent volumes` | yes |
| C7 | `src/config/container-pipeline.spec.ts` `container log pipeline > compose services configure json-file log rotation capped at 10m x 5` | yes |
| C8 | `src/config/container-pipeline.spec.ts` `container log pipeline > compose api service mounts no log-file volumes` | yes |
| C9 | `src/config/container-pipeline.spec.ts` `container log pipeline > compose observability profile pins loki and alloy with no latest tags` | yes - closed in dea9def |
| C10 | `src/config/container-pipeline.spec.ts` `container log pipeline > compose loki binds localhost 3100 with readonly config, volume, and ready check` | yes |
| C11 | `src/config/container-pipeline.spec.ts` `container log pipeline > loki config enables tsdb, structured metadata, and differentiated retention` | yes (together with C17 for the `{category="audit"}` `2160h` rule) |
| C12 | `src/config/container-pipeline.spec.ts` `container log pipeline > alloy config discovers labeled containers and compose mounts docker socket readonly` | yes |
| C13 | `src/config/container-pipeline.spec.ts` `container log pipeline > alloy config promotes only low-cardinality labels and pushes to loki` | yes - closed in dea9def |
| C14 | `test -f docker/observability/README.md && grep -q -- '--profile observability' ... && grep -q 'auth_enabled: false' ... && grep -q 'category="audit"' ... && grep -q '| json' ...` | yes |
| C15 | `src/config/container-pipeline.spec.ts` `container log pipeline > Dockerfile copies no env, git, specs, or test directories` | yes - closed in dea9def |
| C16 | `src/config/container-pipeline.spec.ts` `container log pipeline > compose config parses cleanly via js-yaml with named volumes` | yes |
| C17 | `src/config/container-pipeline.spec.ts` `container log pipeline > loki config configures differentiated audit retention stream rule` | yes |
| C18 | `src/config/container-pipeline.spec.ts` `container log pipeline > alloy stage.labels excludes request_id, correlation_id, ip, actor, and path` | yes - closed in dea9def |

## Findings

| Finding | Evidence | Fix | Closed |
| --- | --- | --- | --- |
| Alloy `stage.labels` guard misses second blocks, inline keys, and quoted keys | `src/config/container-pipeline.spec.ts:89-103` — in-memory probe showed a second `stage.labels { values = { request_id = "" } }` returned only `['service', 'environment', 'level', 'category']`, inline `values = { service = "", request_id = "" }` returned only `['service']`, and `"request_id" = ""` returned `[]`; C13 and C18 stay green | Match all `stage.labels` blocks with `/g` (fail if count !== 1 or aggregate all blocks) and parse key-value assignments across inline and quoted keys (e.g. `/"?([A-Za-z0-9_.-]+)"?\s*=/g`) in `container-pipeline.spec.ts` | dea9def |
| `Dockerfile` `COPY`/`ADD` guard misses `./` prefixes and flagged `COPY .` | `src/config/container-pipeline.spec.ts:196-202` — in-memory probe showed `COPY --chown=node:node . /app`, `COPY ./ /app`, and `COPY ./.env ./` all pass C15 (and C4 relies on C15 for the `Dockerfile` half of its claim) | Strip leading flags (`--chown=...`, `--from=...`) and normalize leading `./` on source operands before matching forbidden paths (`.env`, `.env.*`, `.git`, `.specs`, `test`, bare `.`/`./`), and cover `Dockerfile` no-secret `COPY` explicitly in C4 or C15 | dea9def |
| Runtime stage test does not enforce copying only `dist/` (plus `package.json`, `yarn.lock`, prod `node_modules`) | `src/config/container-pipeline.spec.ts:158-169` — asserts `COPY --from=builder ... /app/dist ./dist` is present, but adding `COPY src ./src` or `COPY --from=builder /app/node_modules ./node_modules` to the runtime stage would stay green | Enumerate all `COPY`/`ADD` lines in the `runtime` stage and allow only `package.json yarn.lock ./` and `COPY --from=builder ... /app/dist ./dist` | dea9def |
| Compose image-tag check allows untagged images (implicit `:latest`) | `src/config/container-pipeline.spec.ts:281-285` — in-memory probe showed `postgres` (no tag, implicit `:latest`) passes `not.toMatch(/:latest$/)` | Require every `service.image` to include an explicit non-`latest` tag (`:tag` where `tag !== 'latest'`) or `@sha256:` digest | dea9def |

## Artifact & Runtime Probes (All Sound)

No defects were found in the production config artifacts themselves; all 4 findings above are test-assertion gaps in `src/config/container-pipeline.spec.ts`. Probed directly at `e835841`:

- `docker compose config --quiet` and `docker compose --profile observability config --quiet` exit `0`; `api` overrides `DB_HOST: database` and `REDIS_HOST: redis` over the local `.env`.
- `Dockerfile:26` `HEALTHCHECK` probe executed empirically against ephemeral localhost HTTP servers: HTTP `200` → exit `0`, HTTP `503` → exit `1`, connection refused → exit `1`, empty `PORT` → defaults to `'3000'`.
- `bcrypt@5.1.1` ships prebuilt `napi-v3/bcrypt_lib.node` (`node_modules/bcrypt/lib/binding/napi-v3/bcrypt_lib.node`), verified loading and hashing cleanly under Node `v24.15.0` (ABI-stable N-API v3 compatible with `node:22-bookworm-slim` glibc).
- `git diff --name-only development..e835841 -- src/` contains only `src/config/container-pipeline.spec.ts` (zero runtime `src/` edits); `ROADMAP.md` marks M5b `done` and leaves M5a `planned`.
- `docker/observability/loki-config.yml` (`tsdb`/`v13`, `allow_structured_metadata: true`, `retention_enabled: true`, `delete_request_store: filesystem`, `336h` default, `{category="audit"}` `priority: 1` `2160h`), `docker/observability/alloy-config.alloy` (single `stage.labels` block with `service`, `environment`, `level`, `category`; valid River syntax; pushes to `http://loki:3100/loki/api/v1/push`), and `docker/observability/README.md` (`--profile observability`, `auth_enabled: false` network restriction, operational/`audit`/`request_id`/`actor_id` LogQL queries) all match spec.
