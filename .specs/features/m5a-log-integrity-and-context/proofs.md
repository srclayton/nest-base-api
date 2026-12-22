# m5a-log-integrity-and-context proofs

**HEAD**: d2fb473
**Tree**: clean
**Shell**: /bin/sh
**Result**: 21 pass, 0 fail

| Check | Proof | Result |
| --- | --- | --- |
| C1 | `run unit / ✓ parses SERVICE_NAME and NODE_ENV and rejects invalid values without exposing secrets` | pass |
| C2 | `run unit / ✓ parses TRUST_PROXY and DB_LOGGING and rejects invalid values` | pass |
| C3 | `run unit / ✓ sets required non-secret CI env vars and generates ephemeral RS256 keys` | pass |
| C4 | `run unit / ✓ routes enabled TypeORM events as single-line NDJSON without raw parameters` | pass |
| C5 | `run unit / ✓ suppresses disabled levels and logs slow queries with duration_ms` | pass |
| C6 | `run unit / ✓ attaches service, environment, category, event, outcome, and active request context` | pass |
| C7 | `run unit / ✓ emits distinct fatal level to stderr regardless of LOG_LEVEL` | pass |
| C8 | `run unit / ✓ serializes bigint values as decimal strings` | pass |
| C9 | `run unit / ✓ recursively redacts all 18 sensitive keys case-insensitively` | pass |
| C10 | `run unit / ✓ isolates concurrent contexts and mutates active actor safely` | pass |
| C11 | `run unit / ✓ binds ALS context and emits one monotonic access log across status codes` | pass |
| C12 | `run unit / ✓ isolates concurrent requests and sets PII-minimal actor only on active users` | pass |
| C13 | `run unit / ✓ emits query-stripped structured JSON without mutable state` | pass |
| C14 | `run unit / ✓ emits query-stripped structured JSON and handles empty errors safely` | pass |
| C15 | `run unit / ✓ emits query-stripped structured JSON and preserves mapped DB exceptions` | pass |
| C16 | `run unit / ✓ emits PII-free audit events for login, forgotPassword, and changePassword` | pass |
| C17 | `run unit / ✓ emits PII-free audit events on create, affected role change, and affected delete` | pass |
| C18 | `run e2e / ✓ emits valid single-line NDJSON with context, single guard rejection logs, and all seven audit even` | pass |
| Build | `yarn build` | pass |
| Build | `yarn typecheck` | pass |
| Build | `yarn lint:check` | pass |

## Output

`Run unit` - exit 0

```
    ✓ runs build, typecheck, lint:check, unit, and e2e commands

PASS src/user/user.policy.spec.ts
  canPatchUser
    ✓ allows an admin to patch every property of any user (1 ms)
    ✓ allows a user to patch their own name and email
    ✓ forbids a user from patching their own role
    ✓ forbids a user from patching another name or email
    ✓ forbids a user from patching another user's role

Test Suites: 21 passed, 21 total
Tests:       80 passed, 80 total
Snapshots:   0 total
Time:        3.651 s, estimated 4 s
Ran all test suites.
```

`Run e2e` - exit 0

```
    ✓ logs in with valid OTP, keeps it active, and deletes it on changePassword (382 ms)

{"timestamp":"2026-12-22T02:22:14.997Z","level":"error","service":"nest-base-api","environment":"test","category":"operational","context":"TypeORM","message":"INSERT INTO \"user\" (username, email, name, password, role)\n         VALUES ($1, $2, $3, $4, $5)","event":"db.query_error","error":{"name":"error","message":"invalid input value for enum user_role_enum: \"superadmin\"","code":"22P02","stack":"error: invalid input value for enum user_role_enum: \"superadmin\"\n    at /home/pc/esquadriFacil/backend-m5a/node_modules/pg/lib/client.js:694:17\n    at processTicksAndRejections (node:internal/process/task_queues:104:5)\n    at PostgresQueryRunner.query (/home/pc/esquadriFacil/backend-m5a/src/driver/postgres/PostgresQueryRunner.ts:254:25)\n    at DataSource.query (/home/pc/esquadriFacil/backend-m5a/src/data-source/DataSource.ts:541:20)\n    at Object.<anonymous> (/home/pc/esquadriFacil/backend-m5a/test/migrations.e2e-spec.ts:94:5)"},"parameter_count":5}
PASS test/migrations.e2e-spec.ts
  initial schema migration
    ✓ creates the user and one_time_password tables on an empty database (66 ms)
    ✓ rejects a role outside the enum domain (57 ms)
    ✓ applies no migration when run a second time (30 ms)
    ✓ boots the app with synchronize disabled without altering the migrated schema (109 ms)

Test Suites: 8 passed, 8 total
Tests:       59 passed, 59 total
Snapshots:   0 total
Time:        12.086 s, estimated 276 s
Ran all test suites.
```
