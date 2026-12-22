# m5b-container-log-pipeline proofs

**HEAD**: 81114fb
**Tree**: clean
**Shell**: /bin/sh
**Result**: 21 pass, 0 fail

| Check | Proof | Result |
| --- | --- | --- |
| C1 | `run unit / ✓ container log pipeline > Dockerfile uses multi-stage node:22-bookworm-slim with frozen yarn insta` | pass |
| C2 | `run unit / ✓ container log pipeline > Dockerfile runtime stage runs as non-root node with NODE_ENV=production` | pass |
| C3 | `run unit / ✓ container log pipeline > Dockerfile defines a Node fetch HEALTHCHECK targeting /health` | pass |
| C4 | `run unit / ✓ container log pipeline > .dockerignore excludes secrets, build outputs, specs, tests, and logs` | pass |
| C5 | `run unit / ✓ container log pipeline > compose api service configures env overrides, label, restart, and health` | pass |
| C6 | `run unit / ✓ container log pipeline > compose database and redis declare health checks and persistent volumes` | pass |
| C7 | `run unit / ✓ container log pipeline > compose services configure json-file log rotation capped at 10m x 5` | pass |
| C8 | `run unit / ✓ container log pipeline > compose api service mounts no log-file volumes` | pass |
| C9 | `run unit / ✓ container log pipeline > compose observability profile pins loki and alloy with no latest tags` | pass |
| C10 | `run unit / ✓ container log pipeline > compose loki binds localhost 3100 with readonly config, volume, and read` | pass |
| C11 | `run unit / ✓ container log pipeline > loki config enables tsdb, structured metadata, and differentiated retent` | pass |
| C12 | `run unit / ✓ container log pipeline > alloy config discovers labeled containers and compose mounts docker sock` | pass |
| C13 | `run unit / ✓ container log pipeline > alloy config promotes only low-cardinality labels and pushes to loki` | pass |
| C14 | `test -f docker/observability/README.md && grep -q -- '--profile observability' docker/observability/README.md ` | pass |
| C15 | `run unit / ✓ container log pipeline > Dockerfile copies no env, git, specs, or test directories` | pass |
| C16 | `run unit / ✓ container log pipeline > compose config parses cleanly via js-yaml with named volumes` | pass |
| C17 | `run unit / ✓ container log pipeline > loki config configures differentiated audit retention stream rule` | pass |
| C18 | `run unit / ✓ container log pipeline > alloy stage.labels excludes request_id, correlation_id, ip, actor, and p` | pass |
| Build | `yarn build` | pass |
| Build | `yarn typecheck` | pass |
| Build | `yarn lint:check` | pass |

## Output

`Run unit` - exit 0

```
  ✓ container log pipeline > compose services configure json-file log rotation capped at 10m x 5 (2 ms)
  ✓ container log pipeline > compose api service mounts no log-file volumes (1 ms)
  ✓ container log pipeline > compose observability profile pins loki and alloy with no latest tags (1 ms)
  ✓ container log pipeline > compose loki binds localhost 3100 with readonly config, volume, and ready check (1 ms)
  ✓ container log pipeline > loki config enables tsdb, structured metadata, and differentiated retention (1 ms)
  ✓ container log pipeline > loki config configures differentiated audit retention stream rule
  ✓ container log pipeline > alloy config discovers labeled containers and compose mounts docker socket readonly (1 ms)
  ✓ container log pipeline > alloy config promotes only low-cardinality labels and pushes to loki (1 ms)
  ✓ container log pipeline > alloy stage.labels excludes request_id, correlation_id, ip, actor, and path

Test Suites: 1 passed, 1 total
Tests:       17 passed, 17 total
Snapshots:   0 total
Time:        1.896 s, estimated 2 s
Ran all test suites matching /src\/config\/container-pipeline.spec.ts/i.
```

`test -f docker/observability/README.md && grep -q -- '--profile observability' docker/observability/README.md ` - exit 0

```
(no output)
```
