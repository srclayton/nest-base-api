import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddOtpExpiresAt1700000000003 implements MigrationInterface {
  name = 'AddOtpExpiresAt1700000000003';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "one_time_password" ADD COLUMN "expiresAt" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "one_time_password" DROP COLUMN "expiresAt"`,
    );
  }
}
