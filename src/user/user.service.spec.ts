import { Repository } from 'typeorm';
import { User } from './entities/user.entity';
import { UserService } from './user.service';

describe('UserService.findAccessById', () => {
  let repository: { findOne: jest.Mock };
  let service: UserService;

  beforeEach(() => {
    repository = { findOne: jest.fn() };
    service = new UserService(
      repository as unknown as Repository<User>,
      {} as never,
    );
  });

  it('returns the access record for an existing user', async () => {
    repository.findOne.mockResolvedValue({
      id: 'user-1',
      role: 'admin',
      isActive: true,
    });

    const access = await service.findAccessById('user-1');

    expect(access).toEqual({ id: 'user-1', role: 'admin', isActive: true });
    expect(repository.findOne).toHaveBeenCalledWith({
      select: ['id', 'role', 'isActive'],
      where: { id: 'user-1' },
    });
  });

  it('returns null when the user does not exist', async () => {
    repository.findOne.mockResolvedValue(null);

    await expect(service.findAccessById('missing')).resolves.toBeNull();
  });
});
