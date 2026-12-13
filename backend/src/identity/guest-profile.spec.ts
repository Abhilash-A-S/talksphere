import { guestSetup, isAdult } from './guest-profile';

describe('guest onboarding validation', () => {
  const today = new Date('2026-12-13T00:00:00Z');

  it('allows the eighteenth birthday and rejects one day before it', () => {
    expect(isAdult('2008-12-13', today)).toBe(true);
    expect(isAdult('2008-12-14', today)).toBe(false);
  });

  it('accepts a normalized nickname and an undisclosed gender', () => {
    expect(guestSetup.parse({ nickname: '  Alex  ', dateOfBirth: '1998-05-12' }))
      .toEqual({ nickname: 'Alex', gender: null, dateOfBirth: '1998-05-12' });
  });

  it('rejects impossible dates and blank nicknames', () => {
    expect(guestSetup.safeParse({ nickname: 'Alex', dateOfBirth: '2000-02-30' }).success).toBe(false);
    expect(guestSetup.safeParse({ nickname: '  ', dateOfBirth: '1998-05-12' }).success).toBe(false);
  });
});
