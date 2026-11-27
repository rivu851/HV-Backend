import { z } from 'zod';
import { objectId } from './productValidation.js';

export const productIdParams = z.strictObject({ productId: objectId });
const queryInt = (min, max, value) =>
  z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.int().min(min).max(max))
    .default(value);
const dimensions = {
  widthMm: z.int().min(45).max(190).default(62),
  heightMm: z.int().min(35).max(260).default(43),
};
export const singlePDFQuery = z.strictObject({
  copies: queryInt(1, 500, 1),
  widthMm: queryInt(45, 190, 62),
  heightMm: queryInt(35, 260, 43),
});
const entry = z.strictObject({
  productId: objectId,
  copies: z.int().min(1).max(500),
});
export const bulkPDFBody = z
  .strictObject({ products: z.array(entry).min(1).max(500), ...dimensions })
  .refine(
    ({ products }) =>
      new Set(products.map(({ productId }) => productId)).size ===
      products.length,
    { path: ['products'], message: 'Use one entry per product' },
  );
