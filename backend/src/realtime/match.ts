export type MatchProfile = {
  actor: string;
  kind: 'guest' | 'member';
  gender: string | null;
  preference: string | null;
  mode: 'random' | 'interests';
  interests: string[];
};

export function compatible(a: MatchProfile, b: MatchProfile) {
  if (a.actor === b.actor || a.kind !== b.kind || a.mode !== b.mode) return false;
  if (a.preference && a.preference !== b.gender) return false;
  if (b.preference && b.preference !== a.gender) return false;
  return a.mode === 'random' || a.interests.some(value => b.interests.includes(value));
}
