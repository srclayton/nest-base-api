# m1-safe-foundation verification

**Verdict**: PASS
**Proofs**: `proofs.md` at ec8743a
**Verifier**: independent sub-agent (author != verifier)

## Checks

| Check | Test | Holds |
| --- | --- | --- |
| C1 | `test/user.e2e-spec.ts` `lets an admin create a user and rejects a duplicate email with 409` | yes - asserts 201, the user row exists, duplicate email 409 and count unchanged |
| C2 | `test/user.e2e-spec.ts` `forbids a non-admin from creating a user` | yes - asserts 403 and that no user row was created |
| C3 | `test/user.e2e-spec.ts` `lets an admin change a role, rejects a missing target with 404, and applies a self-demotion on the next request` | yes - asserts 200 with the role persisted, 404 on an unknown target, self-demotion persisted |
| C4 | `test/user.e2e-spec.ts` `forbids a non-admin from changing a role and rejects an unknown property with 422` | yes - asserts 403 with the role unchanged and 422 on an unknown property |
| C5 | `test/user.e2e-spec.ts` `lets a user update their own name` | yes - asserts 200 and the persisted value |
| C6 | `test/user.e2e-spec.ts` `forbids a user from updating another profile` | yes - asserts 403 and that the target was unchanged |
| C7 | `test/user.e2e-spec.ts` `lets an admin soft-delete a user` | yes - asserts 200 and the soft delete persisted |
| C8 | `test/user.e2e-spec.ts` `forbids a non-admin from deleting a user` | yes - asserts 403 and the user stays active |
| C9 | `test/user.e2e-spec.ts` `lets a user read their own profile` | yes - asserts 200 with profile fields and no password |
| C10 | `test/user.e2e-spec.ts` `forbids a non-admin from reading another profile` | yes - asserts 403 on the cross-user read |
| C11 | `test/user.e2e-spec.ts` `rejects an inactive user on a guarded endpoint with 401` | yes - asserts 401 on a guarded endpoint |
| C12 | `test/user.e2e-spec.ts` `rejects a token whose user no longer exists with 401` | yes - asserts 401 after the user row is gone |
| C13 | `test/auth.e2e-spec.ts` `returns the caller id and role from whoIAm` | yes - asserts the full body { statusCode, message: { id, role } } |
| C14 | `test/migrations.e2e-spec.ts` `boots the app with synchronize disabled without altering the migrated schema` | yes - asserts synchronize false and schema unchanged after boot |
| C15 | `test/migrations.e2e-spec.ts` `creates the user and one_time_password tables on an empty database` | yes - asserts both tables and their columns exist |
| C16 | `test/user.e2e-spec.ts` `lets an admin create a user with a role longer than five characters` | yes - asserts the create path accepts a role longer than five characters, on top of the widened column |
| C17 | `test/migrations.e2e-spec.ts` `applies no migration when run a second time` | yes - asserts the second run applies no migration |
| C18 | `test/seed.e2e-spec.ts` `creates one active admin with a bcrypt password` | yes - asserts created, active and bcrypt verified |
| C19 | `test/seed.e2e-spec.ts` `leaves the existing admin unchanged on a second run` | yes - asserts idempotency, still exactly one admin |
| C20 | `test/seed.e2e-spec.ts` `exits with a non-zero status when a variable is missing and creates no user` | yes - asserts the CLI exits non-zero and creates no user |

## Findings

| Finding | Evidence | Fix | Closed |
| --- | --- | --- | --- |
| C20 - the proof did not hold the criterion | `src/database/seeds/admin.seed.spec.ts` `rejects a missing environment variable without touching the database` asserted the guard throws without touching the repository, but the criterion fixes the seed exiting non-zero; the CLI `process.exit(1)` path was unproved | add an e2e test that runs the seed CLI with a missing variable and asserts the non-zero exit plus no user created | ec8743a |
| BASE-16 / AC3 - widened role column not honored by the create path | Throwaway probe at HEAD: admin `POST /user` with `role: 'superadmin'` (9 chars, inside the widened 20) returned 422 `role String must contain at most 5 character(s)`; C16 proved the 20 character acceptance only through a raw SQL insert | raise the create path role validation with the widened column | 8fb2ddb |
| T1 - `migration:generate` script pointed at a nonexistent path | `package.json` - `migration:generate` targeted `src/database/migrations/migration`; the migrations folder is `src/database/migrations` | point the script at the migrations folder | a057f29 |
