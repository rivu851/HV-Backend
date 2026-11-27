import { z } from 'zod';
import { batchStatuses } from '../models/Batch.js';
import { objectId, pagination } from './productValidation.js';

const date = z.iso
  .date()
  .transform((value) => new Date(value + 'T00:00:00.000Z'));

export const batchBody = z
  .strictObject({
    productId: objectId,
    batchNumber: z.string().trim().min(1).max(80),
    manufacturingDate: date,
    expiryDate: date,
    quantity: z.int().positive().max(2147483647),
  })
  .refine((value) => value.expiryDate > value.manufacturingDate, {
    path: ['expiryDate'],
    message: 'Expiry date must be later than manufacturing date',
  });

export const batchQuery = z.strictObject({
  ...pagination,
  productId: objectId.optional(),
  batchNumber: z.string().trim().min(1).max(80).optional(),
  status: z.enum(batchStatuses).optional(),
});
