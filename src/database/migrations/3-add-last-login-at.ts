import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddLastLoginAt1700000000002 implements MigrationInterface {
  name = 'AddLastLoginAt1700000000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \"user\" ADD COLUMN \"lastLoginAt\" timestamp`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE \"user\" DROP COLUMN \"lastLoginAt\"`);
  }
}
