import { DataSource } from 'typeorm';
import { seedAdmin } from './admin.seed';

describe('seedAdmin', () => {
  it('rejects a missing environment variable without touching the database', async () => {
    const getRepository = jest.fn();
    const dataSource = { getRepository } as unknown as DataSource;

    for (const key of ['ADMIN_USERNAME', 'ADMIN_EMAIL', 'ADMIN_PASSWORD']) {
      const env: NodeJS.ProcessEnv = {
        ADMIN_USERNAME: 'admin',
        ADMIN_EMAIL: 'admin@example.com',
        ADMIN_PASSWORD: 'secret123',
      };
      delete env[key];

      await expect(seedAdmin(dataSource, env)).rejects.toThrow(key);
    }

    expect(getRepository).not.toHaveBeenCalled();
  });
});
