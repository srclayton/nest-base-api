import { hash } from 'bcrypt';
import { DataSource } from 'typeorm';
import { User } from '../../user/entities/user.entity';

const REQUIRED_ENV = ['ADMIN_USERNAME', 'ADMIN_EMAIL', 'ADMIN_PASSWORD'];

export async function seedAdmin(
  dataSource: DataSource,
  env: NodeJS.ProcessEnv,
): Promise<'created' | 'exists'> {
  const missing = REQUIRED_ENV.filter((key) => !env[key]);
  if (missing.length > 0) {
    throw new Error(`Missing environment variable: ${missing.join(', ')}`);
  }

  const repository = dataSource.getRepository(User);
  const existing = await repository.findOne({
    where: [{ username: env.ADMIN_USERNAME }, { email: env.ADMIN_EMAIL }],
  });
  if (existing) return 'exists';

  const admin = repository.create({
    username: env.ADMIN_USERNAME,
    name: env.ADMIN_USERNAME,
    password: await hash(env.ADMIN_PASSWORD, 10),
    email: env.ADMIN_EMAIL,
    role: 'admin',
    isActive: true,
  });
  await repository.save(admin);
  return 'created';
}

if (require.main === module) {
  void (async () => {
    const { AppDataSource } = await import('../data-source');
    try {
      await AppDataSource.initialize();
      const result = await seedAdmin(AppDataSource, process.env);
      console.log(
        result === 'created'
          ? 'Admin created'
          : 'Admin already exists; nothing to do',
      );
      await AppDataSource.destroy();
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
      if (AppDataSource.isInitialized) await AppDataSource.destroy();
      process.exit(1);
    }
  })();
}
