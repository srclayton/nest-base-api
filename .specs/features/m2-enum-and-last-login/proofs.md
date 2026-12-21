# m2-enum-and-last-login proofs

**HEAD**: 3954be0
**Tree**: clean
**Shell**: /bin/sh
**Result**: 7 pass, 0 fail

| Check | Proof | Result |
| --- | --- | --- |
| C1 | `run e2e / ✓ rejects a create with a role outside the enum domain and creates no user` | pass |
| C2 | `run e2e / ✓ creates the user and one_time_password tables on an empty database` | pass |
| C3 | `run e2e / ✓ records lastLoginAt on a successful login` | pass |
| C4 | `run e2e / ✓ leaves lastLoginAt unchanged on a failed login` | pass |
| Build | `yarn build` | pass |
| Build | `yarn typecheck` | pass |
| Build | `yarn lint:check` | pass |

## Output

`Run e2e` - exit 0

```
    ✓ records lastLoginAt on a successful login (101 ms)
    ✓ leaves lastLoginAt unchanged on a failed login (100 ms)

PASS test/migrations.e2e-spec.ts
  initial schema migration
    ✓ creates the user and one_time_password tables on an empty database (80 ms)
    ✓ rejects a role outside the enum domain (66 ms)
    ✓ applies no migration when run a second time (44 ms)
    ✓ boots the app with synchronize disabled without altering the migrated schema (109 ms)

Test Suites: 4 passed, 4 total
Tests:       24 passed, 24 total
Snapshots:   0 total
Time:        -267.276 s, estimated 7 s
Ran all test suites.
```
