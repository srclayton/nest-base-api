import { MigrationInterface, QueryRunner } from 'typeorm';

export class UserRoleEnum1700000000001 implements MigrationInterface {
  name = 'UserRoleEnum1700000000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "user_role_enum" AS ENUM ('user', 'admin')`,
    );
    // A coluna tem DEFAULT 'user'; o Postgres não troca o tipo automaticamente.
    await queryRunner.query(
      `ALTER TABLE "user" ALTER COLUMN "role" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TABLE "user" ALTER COLUMN "role" TYPE "user_role_enum" USING "role"::text::"user_role_enum"`,
    );
    await queryRunner.query(
      `ALTER TABLE "user" ALTER COLUMN "role" SET DEFAULT 'user'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "user" ALTER COLUMN "role" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TABLE "user" ALTER COLUMN "role" TYPE character varying(20) USING "role"::text`,
    );
    await queryRunner.query(`DROP TYPE "user_role_enum"`);
  }
}
