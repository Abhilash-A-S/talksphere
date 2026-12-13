import { z } from 'zod';
import { gender } from '../validation';

export type GuestProfile = { nickname: string; gender: z.infer<typeof gender> | null };

export const guestSetup = z.object({
  nickname: z.string().trim().min(2, 'Use at least two characters for your nickname.')
    .max(40, 'Use at most 40 characters for your nickname.')
    .regex(/^[^\p{Cc}\p{Cf}]+$/u, 'Use a nickname without control characters.'),
  gender: gender.nullish().transform(value => value ?? null),
  dateOfBirth: z.iso.date({ error: 'Enter a valid date of birth.' }),
});

// Compare calendar dates in UTC so eligibility does not depend on time of day.
export function isAdult(dateOfBirth: string, today = new Date()): boolean {
  const [year, month, day] = today.toISOString().slice(0, 10).split('-');
  const cutoff = `${Number(year) - 18}-${month}-${day}`;
  return dateOfBirth <= cutoff;
}
