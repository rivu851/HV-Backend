import { z } from 'zod';
import { productStatuses } from '../models/Product.js';

export const objectId = z
  .string()
  .regex(/^[a-f0-9]{24}$/i)
  .transform((value) => value.toLowerCase());
export const idParams = z.strictObject({ id: objectId });
export const pagination = {
  page: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.int().min(1).max(10000))
    .default(1),
  limit: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.int().min(1).max(100))
    .default(20),
};
const text = (length) => z.string().trim().min(1).max(length);
const optionalText = (length) => z.string().trim().max(length).optional();
const category = text(120);
const flavour = text(80);
const sku = text(64)
  .toUpperCase()
  .pipe(z.string().regex(/^[A-Z0-9][A-Z0-9_-]{0,63}$/));
const list = z.array(text(300)).max(50).optional();
const fields = {
  name: text(120),
  sku,
  category: category.optional(),
  categoryId: objectId.optional(),
  brand: text(120).optional(),
  weight: z.number().positive(),
  weightUnit: z.enum(['g', 'kg']),
  flavour: flavour.optional(),
  price: z.number().nonnegative().optional(),
  description: optionalText(2000),
  shortDescription: optionalText(300),
  ingredients: list,
  benefits: list,
  warnings: list,
  usageInstructions: optionalText(2000),
  nutritionFacts: z
    .array(
      z.strictObject({
        name: text(100),
        amount: z.number().nonnegative(),
        unit: text(32),
      }),
    )
    .max(50)
    .optional(),
  servingsPerContainer: z.number().positive().optional(),
  servingSize: text(100).optional(),
  imageUrls: z
    .array(
      z
        .url({ protocol: /^https?$/ })
        .max(1000)
        .refine((value) => {
          const url = URL.parse(value);
          return url && !url.username && !url.password;
        }),
    )
    .max(10)
    .optional(),
  status: z.enum(productStatuses).optional(),
};
const noDuplicateCategory = (input) => !(input.category && input.categoryId);
export const productBody = z
  .strictObject(fields)
  .refine(
    (input) =>
      !!(input.category || input.categoryId) && noDuplicateCategory(input),
    {
      path: ['categoryId'],
      message: 'Provide a category ID or a legacy category name',
    },
  );
export const productPatch = z
  .strictObject(fields)
  .partial()
  .refine(
    (input) => Object.keys(input).length > 0 && noDuplicateCategory(input),
  );
export const productQuery = z.strictObject({
  ...pagination,
  search: text(100).optional(),
  category: category.optional(),
  categoryId: objectId.optional(),
  flavour: flavour.optional(),
  weight: z
    .string()
    .regex(/^\d+(?:\.\d+)?$/)
    .transform(Number)
    .pipe(z.number().positive())
    .optional(),
  weightUnit: z.enum(['g', 'kg']).optional(),
  sku: sku.optional(),
  status: z.enum(productStatuses).optional(),
  sort: z
    .enum(['newest', 'oldest', 'name', 'sku', 'weight', 'price'])
    .default('newest'),
});
