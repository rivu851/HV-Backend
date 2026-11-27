import mongoose from 'mongoose';
import Batch from '../models/Batch.js';
import Product from '../models/Product.js';
import ProductUnit from '../models/ProductUnit.js';
import ApiError from '../utils/ApiError.js';
import ApiResponse from '../utils/ApiResponse.js';
import { ensureIndexes } from '../utils/ensureIndexes.js';
import { paginate } from '../utils/paginate.js';

async function getBatch(id) {
  const batch = await Batch.findById(id).select('-__v').lean();
  if (!batch) throw new ApiError(404, 'BATCH_NOT_FOUND', 'Batch not found');
  return batch;
}

export async function createBatch(req, res) {
  const body = req.validated.body;
  await ensureIndexes(Batch);
  const batch = await mongoose.connection.transaction(async (session) => {
    const activeProduct = await Product.updateOne(
      { _id: body.productId, status: 'ACTIVE' },
      { $inc: { __v: 1 } },
      { session, timestamps: false },
    );
    if (!activeProduct.matchedCount) {
      if (!(await Product.exists({ _id: body.productId }).session(session))) {
        throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
      }
      throw new ApiError(409, 'PRODUCT_INACTIVE', 'Product is inactive');
    }
    return new Batch(body).save({ session });
  });
  const data = batch.toObject();
  delete data.__v;
  res.status(201).json(new ApiResponse('Batch created', data));
}

export async function getAllBatches(req, res) {
  const { page, limit, ...filter } = req.validated.query;
  res.json(
    new ApiResponse(
      'Batches retrieved',
      await paginate(Batch, filter, { page, limit }),
    ),
  );
}

export async function getBatchById(req, res) {
  res.json(
    new ApiResponse('Batch retrieved', await getBatch(req.validated.params.id)),
  );
}

export async function getBatchSummary(req, res) {
  const batch = await getBatch(req.validated.params.id);
  const [activeQuantity, revokedQuantity] = await Promise.all([
    ProductUnit.countDocuments({ batchId: batch._id, status: 'ACTIVE' }),
    ProductUnit.countDocuments({ batchId: batch._id, status: 'REVOKED' }),
  ]);
  res.json(
    new ApiResponse('Batch summary retrieved', {
      batchId: batch._id,
      quantity: batch.quantity,
      generatedQuantity: batch.generatedQuantity,
      remainingQuantity: batch.quantity - batch.generatedQuantity,
      activeQuantity,
      revokedQuantity,
      status: batch.status,
    }),
  );
}
