# m2-enum-and-last-login proofs

**HEAD**: 462c3e6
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
    ✓ leaves the existing admin unchanged on a second run (93 ms)
    ✓ exits with a non-zero status when a variable is missing and creates no user (529 ms)

PASS test/migrations.e2e-spec.ts
  initial schema migration
    ✓ creates the user and one_time_password tables on an empty database (81 ms)
    ✓ rejects a role outside the enum domain (66 ms)
    ✓ applies no migration when run a second time (42 ms)
    ✓ boots the app with synchronize disabled without altering the migrated schema (109 ms)

Test Suites: 4 passed, 4 total
Tests:       24 passed, 24 total
Snapshots:   0 total
Time:        7.205 s
Ran all test suites.
```
