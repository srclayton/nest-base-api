# m2-enum-and-last-login verification

**Verdict**: PASS
**Proofs**: `proofs.md` at 9c5a652
**Verifier**: independent sub-agent (author != verifier)

## Checks

| Check | Test | Holds |
| --- | --- | --- |
| C1 | `test/user.e2e-spec.ts` `rejects a create with a role outside the enum domain and creates no user` | yes - asserts 422 and that no user row was created |
| C2 | `test/migrations.e2e-spec.ts` `creates the user and one_time_password tables on an empty database` | yes - asserts the `user.role` column `udt_name` is `user_role_enum` |
| C3 | `test/auth.e2e-spec.ts` `records lastLoginAt on a successful login` | yes - asserts `lastLoginAt` is set on the user after a successful login |
| C4 | `test/auth.e2e-spec.ts` `leaves lastLoginAt unchanged on a failed login` | yes - asserts `lastLoginAt` still equals the value set by the prior successful login after a failed login |

## Findings

| Finding | Evidence | Fix | Closed |
| --- | --- | --- | --- |
| Entity cannot declare the custom type `user_role_enum`; TypeORM rejects unknown column types in metadata | throw at EntityMetadataValidator: Data type "user_role_enum" in "User.role" is not supported by "postgres" | entity declares the domain via `@Column({ type: 'enum', enum: ['user', 'admin'] })`; the DB-level guarantee remains the native enum created by migration | 3954be0 |
| C4 only proved `lastLoginAt` null before the failed login | original test asserted `toBeNull()` | the test now performs a successful login first, then a failed login, and asserts `lastLoginAt` still equals the earlier value | 9c5a652 |
