import { z } from 'zod';

export const email = z.string().trim().max(254).toLowerCase().pipe(z.email());
const bcryptLength = (value) => Buffer.byteLength(value, 'utf8') <= 72;
const currentPassword = z.string().min(1).max(72).refine(bcryptLength);
export const newPassword = z
  .string()
  .min(12)
  .max(72)
  .refine(bcryptLength, 'Passwords must be at most 72 UTF-8 bytes');
export const loginBody = z.strictObject({
  email,
  password: currentPassword,
  accountType: z.enum(['ADMIN', 'CUSTOMER']).optional(),
});
export const changePasswordBody = z
  .strictObject({ currentPassword, newPassword })
  .refine((input) => input.currentPassword !== input.newPassword, {
    path: ['newPassword'],
    message: 'Choose a different password',
  });
export const registerBody = z.strictObject({
  name: z.string().trim().min(1).max(120),
  email,
  password: newPassword,
});
export const seedBody = registerBody;
