export type UserActor = {
  id: string;
  role: string;
};

export function canPatchUser(
  actor: UserActor,
  targetId: string,
  property: string,
): boolean {
  if (actor.role === 'admin') return true;
  return (
    actor.id === targetId && (property === 'name' || property === 'email')
  );
}
