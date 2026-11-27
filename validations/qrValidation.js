import { z } from 'zod';
import { serialPattern, unitStatuses } from '../models/ProductUnit.js';
import { objectId, pagination } from './productValidation.js';

export const generationBody = z.strictObject({
  batchId: objectId,
  quantity: z.int().positive(),
});
export const generationHeaders = z.object({
  'idempotency-key': z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/),
});
const fields = {
  ...pagination,
  status: z.enum(unitStatuses).optional(),
};
export const qrQuery = z.strictObject({
  ...fields,
  productId: objectId.optional(),
  batchId: objectId.optional(),
});
export const batchQRQuery = z.strictObject(fields);
export const batchParams = z.strictObject({ batchId: objectId });
export const serialParams = z.strictObject({
  serialNumber: z.string().regex(serialPattern),
});
