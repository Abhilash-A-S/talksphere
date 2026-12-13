import { compatible, type MatchProfile } from './match';

const guest: MatchProfile = {
  actor: 'a', kind: 'guest', gender: 'female', preference: null, mode: 'random', interests: [],
};

describe('discovery', () => {
  it('supports random matching with undisclosed gender when neither user filters', () => {
    expect(compatible(guest, { ...guest, actor: 'b', gender: null })).toBe(true);
  });

  it('honors each participant’s preference separately from profile gender', () => {
    expect(compatible({ ...guest, preference: 'male' }, { ...guest, actor: 'b', gender: 'male' })).toBe(true);
    expect(compatible({ ...guest, preference: 'male' }, { ...guest, actor: 'b', gender: null })).toBe(false);
    expect(compatible(guest, { ...guest, actor: 'b', preference: 'male' })).toBe(false);
  });

  it('requires a shared interest and separates guest sessions from saved chats', () => {
    const profile = { ...guest, mode: 'interests' as const, interests: ['film'] };
    expect(compatible(profile, { ...profile, actor: 'b', interests: ['food', 'film'] })).toBe(true);
    expect(compatible(profile, { ...profile, actor: 'b', interests: ['food'] })).toBe(false);
    expect(compatible(profile, { ...profile, actor: 'b', kind: 'member' })).toBe(false);
    expect(compatible(profile, profile)).toBe(false);
  });
});
