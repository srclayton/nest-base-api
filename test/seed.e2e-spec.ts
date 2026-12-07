import { compare } from 'bcrypt';
import { spawnSync } from 'child_process';
import { resolve } from 'path';
import { DataSource, Repository } from 'typeorm';
import { seedAdmin } from '../src/database/seeds/admin.seed';
import { User } from '../src/user/entities/user.entity';
import { resetDatabase } from './support/database';

const ENV = {
  ADMIN_USERNAME: 'admin',
  ADMIN_EMAIL: 'admin@example.com',
  ADMIN_PASSWORD: 'secret123',
};

const seedCliPath = resolve(__dirname, '../src/database/seeds/admin.seed.ts');

function runSeedCli(): { status: number | null } {
  const result = spawnSync(
    process.execPath,
    ['-r', 'ts-node/register/transpile-only', seedCliPath],
    {
      cwd: process.cwd(),
      encoding: 'utf8',
      env: {
        ...process.env,
        ADMIN_USERNAME: 'admin',
        ADMIN_EMAIL: 'admin@example.com',
        ADMIN_PASSWORD: '',
        DB_DATABASE: 'esquadri_test',
      } as NodeJS.ProcessEnv,
    },
  );
  return { status: result.status };
}

describe('admin seed (e2e)', () => {
  let dataSource: DataSource;
  let users: Repository<User>;

  beforeEach(async () => {
    dataSource = await resetDatabase();
    users = dataSource.getRepository(User);
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  it('creates one active admin with a bcrypt password', async () => {
    const result = await seedAdmin(dataSource, ENV);

    expect(result).toBe('created');

    const admins = await users.find({ where: { role: 'admin' } });
    expect(admins).toHaveLength(1);
    expect(admins[0].username).toBe(ENV.ADMIN_USERNAME);
    expect(admins[0].email).toBe(ENV.ADMIN_EMAIL);
    expect(admins[0].isActive).toBe(true);
    expect(admins[0].password).not.toBe(ENV.ADMIN_PASSWORD);
    await expect(compare(ENV.ADMIN_PASSWORD, admins[0].password)).resolves.toBe(
      true,
    );
  });

  it('leaves the existing admin unchanged on a second run', async () => {
    await seedAdmin(dataSource, ENV);
    const before = await users.findOne({
      where: { username: ENV.ADMIN_USERNAME },
    });

    const result = await seedAdmin(dataSource, ENV);

    expect(result).toBe('exists');
    const after = await users.findOne({
      where: { username: ENV.ADMIN_USERNAME },
    });
    expect(after.id).toBe(before.id);
    expect(after.password).toBe(before.password);
    expect(await users.count({ where: { role: 'admin' } })).toBe(1);
  });

  it('exits with a non-zero status when a variable is missing and creates no user', async () => {
    const { status } = runSeedCli();

    expect(status).toBe(1);
    expect(await users.count()).toBe(0);
  });
});
