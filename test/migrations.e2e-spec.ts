import { DataSource } from 'typeorm';
import { createTestApp, resetDatabase } from './support/database';

async function listTables(dataSource: DataSource): Promise<string[]> {
  const tables: { table_name: string }[] = await dataSource.query(
    `SELECT table_name
       FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name`,
  );
  return tables.map((table) => table.table_name);
}

describe('initial schema migration', () => {
  let dataSource: DataSource;

  beforeEach(async () => {
    dataSource = await resetDatabase();
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  it('creates the user and one_time_password tables on an empty database', async () => {
    expect(await listTables(dataSource)).toEqual([
      'migrations',
      'one_time_password',
      'user',
    ]);

    const columns: {
      column_name: string;
      data_type: string;
      character_maximum_length: number | null;
      is_nullable: string;
    }[] = await dataSource.query(
      `SELECT column_name, data_type, character_maximum_length, is_nullable
         FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'user'
        ORDER BY ordinal_position`,
    );

    expect(columns.map((column) => column.column_name)).toEqual([
      'id',
      'username',
      'email',
      'name',
      'password',
      'createdAt',
      'updatedAt',
      'deletedAt',
      'isActive',
      'role',
    ]);

    const byName = Object.fromEntries(
      columns.map((column) => [column.column_name, column]),
    );
    expect(byName.id.data_type).toBe('uuid');
    expect(byName.username.data_type).toBe('character varying');
    expect(byName.username.character_maximum_length).toBe(50);
    expect(byName.email.character_maximum_length).toBe(50);
    expect(byName.name.character_maximum_length).toBe(100);
    expect(byName.password.character_maximum_length).toBe(60);
    expect(byName.createdAt.data_type).toBe('timestamp without time zone');
    expect(byName.updatedAt.data_type).toBe('timestamp without time zone');
    expect(byName.deletedAt.is_nullable).toBe('YES');
    expect(byName.isActive.data_type).toBe('boolean');
    expect(byName.role.data_type).toBe('character varying');
    expect(byName.role.character_maximum_length).toBe(20);
  });

  it('accepts a 20 character role', async () => {
    const role = 'a'.repeat(20);

    await dataSource.query(
      `INSERT INTO "user" (username, email, name, password, role)
       VALUES ($1, $2, $3, $4, $5)`,
      ['role-user', 'role@example.com', 'Role User', 'password', role],
    );

    const rows: { role: string; length: string }[] = await dataSource.query(
      `SELECT role, length(role) AS length FROM "user" WHERE username = $1`,
      ['role-user'],
    );

    expect(rows).toHaveLength(1);
    expect(rows[0].role).toBe(role);
    expect(Number(rows[0].length)).toBe(20);
  });

  it('applies no migration when run a second time', async () => {
    const applied = await dataSource.runMigrations();

    expect(applied).toHaveLength(0);
  });

  it('boots the app with synchronize disabled without altering the migrated schema', async () => {
    const schemaBefore = await listTables(dataSource);

    const app = await createTestApp();
    try {
      const appDataSource = app.get(DataSource);
      expect(appDataSource.options.synchronize).toBe(false);

      const schemaAfter = await listTables(dataSource);
      expect(schemaAfter).toEqual(schemaBefore);
      expect(schemaAfter).toEqual(['migrations', 'one_time_password', 'user']);
    } finally {
      await app.close();
    }
  });
});
