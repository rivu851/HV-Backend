import { z } from 'zod';
import { objectId, pagination } from './productValidation.js';

const from = z.iso
  .date()
  .transform((value) => new Date(value + 'T00:00:00.000Z'))
  .optional();
const to = z.iso
  .date()
  .transform(
    (value) => new Date(Date.parse(value + 'T00:00:00.000Z') + 86400000),
  )
  .optional();
const range = ({ from, to }) => !from || !to || from < to;
export const analyticsDates = z
  .strictObject({ from, to })
  .refine(range, 'Date range is invalid');
export const analyticsScans = z
  .strictObject({ ...pagination, from, to, productId: objectId.optional() })
  .refine(range, 'Date range is invalid');
