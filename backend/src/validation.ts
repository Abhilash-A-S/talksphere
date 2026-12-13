import { BadRequestException } from '@nestjs/common';
import { z, ZodType } from 'zod';

export function parse<T>(schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new BadRequestException(result.error.issues[0]?.message ?? 'Invalid request');
  return result.data;
}
export const id = z.uuid();
export const gender = z.enum(['male', 'female', 'nonbinary', 'other']);
export const interests = z.array(z.string().trim().min(1).max(32)).max(12)
  .transform(values => [...new Set(values.map(value => value.toLowerCase()))]);
