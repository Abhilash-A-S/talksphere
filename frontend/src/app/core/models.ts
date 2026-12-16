export type Session =
  | { actor: string; kind: 'guest'; adult: true; profile: { nickname: string; gender: Gender | null; avatar?: string } }
  | { actor: string; kind: 'member'; adult: boolean };
export type GuestSetup = { nickname: string; gender: Gender | null; dateOfBirth: string; avatar?: string };
export type Gender = 'male' | 'female' | 'nonbinary' | 'other';
export const genders: Gender[] = ['male', 'female', 'nonbinary', 'other'];
export type Profile = { id: string; name: string; gender: Gender | null; interests: string[]; avatarUrl: string; hasAvatar: boolean };
export type Room = { id: string; peer: string; name: string; guest?: boolean; avatarUrl?: string; updatedAt?: string; lastMessage?: Pick<Message, 'text' | 'senderId' | 'createdAt'> | null };
export type Message = { id: string; roomId: string; senderId: string; text: string; createdAt: string; imageUrl?: string };
export type Friend = { peer: string; name: string; accepted: boolean; incoming: boolean; conversationId: string; avatarUrl?: string };
export type Notice = { id: string; text: string; readAt: string | null; createdAt: string };
export type Call = { id: string; roomId: string; from: string; to: string; kind: 'audio' | 'video'; canVideo: boolean };
export type MatchChannel = 'text' | 'audio';
export type MatchOffer = { id: string; name: string; avatarUrl?: string; channel: MatchChannel; expiresAt: number };
export type Discovery = { channel: MatchChannel; mode: 'random' | 'interests'; interests: string[]; preference: Gender | null };
export const splitInterests = (value: string) => [...new Set(value.split(',').map(item => item.trim().toLowerCase()).filter(Boolean))];
