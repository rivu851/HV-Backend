import { z } from 'zod';
import { pagination } from './productValidation.js';

export const normalizeName = (name) =>
  name.normalize('NFKC').trim().replace(/\s+/gu, ' ');
export const nameKey = (name) => normalizeName(name).toLowerCase();
export const slugify = (value) =>
  value
    .normalize('NFKD')
    .replace(/\p{Mark}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
const name = z
  .string()
  .max(240)
  .transform(normalizeName)
  .pipe(z.string().min(1).max(120));
const slug = z
  .string()
  .max(240)
  .transform(slugify)
  .pipe(z.string().min(1).max(120));
const status = z.enum(['ACTIVE', 'INACTIVE']);
export const categoryBody = z.strictObject({
  name,
  slug: slug.optional(),
  description: z.string().trim().max(2000).optional(),
  status: status.optional(),
});
export const categoryPatch = categoryBody
  .partial()
  .refine((input) => Object.keys(input).length > 0);
export const categoryQuery = z.strictObject({
  ...pagination,
  search: name.optional(),
  status: status.optional(),
});
