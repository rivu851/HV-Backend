import { z } from 'zod';
import { tokenPattern } from '../models/ProductUnit.js';

export const verificationParams = z.strictObject({
  token: z.string().regex(tokenPattern),
});
export const scanBody = z
  .strictObject({
    eventId: z
      .uuid()
      .transform((id) => id.toLowerCase())
      .optional(),
  })
  .default({});
