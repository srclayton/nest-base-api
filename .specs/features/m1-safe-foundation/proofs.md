# m1-safe-foundation proofs

**HEAD**: ec8743a
**Tree**: clean
**Shell**: /bin/sh
**Result**: 23 pass, 0 fail

| Check | Proof | Result |
| --- | --- | --- |
| C1 | `run e2e / ✓ lets an admin create a user and rejects a duplicate email with 409` | pass |
| C2 | `run e2e / ✓ forbids a non-admin from creating a user` | pass |
| C3 | `run e2e / ✓ lets an admin change a role, rejects a missing target with 404, and applies a self-demotion on the` | pass |
| C4 | `run e2e / ✓ forbids a non-admin from changing a role and rejects an unknown property with 422` | pass |
| C5 | `run e2e / ✓ lets a user update their own name` | pass |
| C6 | `run e2e / ✓ forbids a user from updating another profile` | pass |
| C7 | `run e2e / ✓ lets an admin soft-delete a user` | pass |
| C8 | `run e2e / ✓ forbids a non-admin from deleting a user` | pass |
| C9 | `run e2e / ✓ lets a user read their own profile` | pass |
| C10 | `run e2e / ✓ forbids a non-admin from reading another profile` | pass |
| C11 | `run e2e / ✓ rejects an inactive user on a guarded endpoint with 401` | pass |
| C12 | `run e2e / ✓ rejects a token whose user no longer exists with 401` | pass |
| C13 | `run e2e / ✓ returns the caller id and role from whoIAm` | pass |
| C14 | `run e2e / ✓ boots the app with synchronize disabled without altering the migrated schema` | pass |
| C15 | `run e2e / ✓ creates the user and one_time_password tables on an empty database` | pass |
| C16 | `run e2e / ✓ lets an admin create a user with a role longer than five characters` | pass |
| C17 | `run e2e / ✓ applies no migration when run a second time` | pass |
| C18 | `run e2e / ✓ creates one active admin with a bcrypt password` | pass |
| C19 | `run e2e / ✓ leaves the existing admin unchanged on a second run` | pass |
| C20 | `run e2e / ✓ exits with a non-zero status when a variable is missing and creates no user` | pass |
| Build | `yarn build` | pass |
| Build | `yarn typecheck` | pass |
| Build | `yarn lint:check` | pass |

## Output

`Run e2e` - exit 0

```
  initial schema migration
    ✓ creates the user and one_time_password tables on an empty database (76 ms)
    ✓ accepts a 20 character role (37 ms)
    ✓ applies no migration when run a second time (35 ms)
    ✓ boots the app with synchronize disabled without altering the migrated schema (111 ms)

PASS test/auth.e2e-spec.ts
  auth whoIAm (e2e)
    ✓ returns the caller id and role from whoIAm (110 ms)

Test Suites: 4 passed, 4 total
Tests:       21 passed, 21 total
Snapshots:   0 total
Time:        6.814 s, estimated 8 s
Ran all test suites.
```
