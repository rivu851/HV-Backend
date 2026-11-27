import { Router } from 'express';
import {
  createBatch,
  getAllBatches,
  getBatchById,
  getBatchSummary,
} from '../controllers/batchController.js';
import validate from '../middlewares/validateMiddleware.js';
import asyncHandler from '../utils/asyncHandler.js';
import { batchBody, batchQuery } from '../validations/batchValidation.js';
import { idParams } from '../validations/productValidation.js';

const router = Router();
router.post('/', validate({ body: batchBody }), asyncHandler(createBatch));
router.get('/', validate({ query: batchQuery }), asyncHandler(getAllBatches));
router.get(
  '/:id/summary',
  validate({ params: idParams }),
  asyncHandler(getBatchSummary),
);
router.get('/:id', validate({ params: idParams }), asyncHandler(getBatchById));

export default router;
