import { canPatchUser } from './user.policy';

describe('canPatchUser', () => {
  it('allows an admin to patch every property of any user', () => {
    const admin = { id: 'admin-1', role: 'admin' };

    for (const property of ['name', 'email', 'role']) {
      expect(canPatchUser(admin, 'someone-else', property)).toBe(true);
    }
  });

  it('allows a user to patch their own name and email', () => {
    const user = { id: 'user-1', role: 'user' };

    expect(canPatchUser(user, 'user-1', 'name')).toBe(true);
    expect(canPatchUser(user, 'user-1', 'email')).toBe(true);
  });

  it('forbids a user from patching their own role', () => {
    const user = { id: 'user-1', role: 'user' };

    expect(canPatchUser(user, 'user-1', 'role')).toBe(false);
  });

  it('forbids a user from patching another name or email', () => {
    const user = { id: 'user-1', role: 'user' };

    expect(canPatchUser(user, 'user-2', 'name')).toBe(false);
    expect(canPatchUser(user, 'user-2', 'email')).toBe(false);
  });

  it("forbids a user from patching another user's role", () => {
    const user = { id: 'user-1', role: 'user' };

    expect(canPatchUser(user, 'user-2', 'role')).toBe(false);
  });
});
