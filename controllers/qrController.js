import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import Batch, { generatableStatuses } from '../models/Batch.js';
import GenerationRequest from '../models/GenerationRequest.js';
import Product from '../models/Product.js';
import ProductUnit from '../models/ProductUnit.js';
import ApiError from '../utils/ApiError.js';
import ApiResponse from '../utils/ApiResponse.js';
import { ensureIndexes } from '../utils/ensureIndexes.js';
import { generateQRBuffer, generateQRSVG } from '../utils/generateQRCode.js';
import { generateSerialNumber } from '../utils/generateSerialNumber.js';
import { generateToken } from '../utils/generateToken.js';
import { paginate } from '../utils/paginate.js';

const retryableKeys = ['uniqueToken', 'serialNumber', 'idempotencyKey'];
const maxAttempts = 3;

function isRetryableDuplicate(error) {
  if (error?.code !== 11000) return false;
  if (
    retryableKeys.some((field) => Object.hasOwn(error.keyPattern ?? {}, field))
  )
    return true;
  // Bulk inserts can expose only the index name in the driver's error message.
  return /\bindex: (?:uniqueToken|serialNumber|idempotencyKey)_1 dup key:/.test(
    error.message,
  );
}

function replay(record, hash) {
  if (record.requestPayloadHash !== hash) {
    throw new ApiError(
      409,
      'IDEMPOTENCY_CONFLICT',
      'Idempotency key was used for a different request',
    );
  }
  return { status: 200, result: record.generationResult };
}

async function reserveBatch(batchId, quantity, session) {
  const batch = await Batch.findOneAndUpdate(
    {
      _id: batchId,
      status: { $in: generatableStatuses },
      $expr: {
        $lte: [{ $add: ['$generatedQuantity', quantity] }, '$quantity'],
      },
    },
    [
      {
        $set: { generatedQuantity: { $add: ['$generatedQuantity', quantity] } },
      },
      {
        $set: {
          status: {
            $cond: [
              { $eq: ['$generatedQuantity', '$quantity'] },
              'GENERATED',
              'PARTIALLY_GENERATED',
            ],
          },
        },
      },
    ],
    { returnDocument: 'after', session, updatePipeline: true },
  ).lean();
  if (batch) return batch;
  if (!(await Batch.exists({ _id: batchId }).session(session))) {
    throw new ApiError(404, 'BATCH_NOT_FOUND', 'Batch not found');
  }
  throw new ApiError(
    409,
    'BATCH_GENERATION_UNAVAILABLE',
    'Batch status or remaining capacity does not permit this request',
  );
}

export async function generateBulkQR(req, res, config) {
  const { batchId, quantity } = req.validated.body;
  const idempotencyKey = req.validated.headers['idempotency-key'];
  const key = { idempotencyKey };
  const requestPayloadHash = createHash('sha256')
    .update(JSON.stringify({ batchId, quantity }))
    .digest('hex');
  const verificationBase = config.VERIFICATION_BASE_URL;
  await Promise.all([Batch, ProductUnit, GenerationRequest].map(ensureIndexes));
  // Successful retries keep working if the configured maximum has since changed.
  const existing = await GenerationRequest.findOne(key).lean();
  if (existing) return respond(res, replay(existing, requestPayloadHash));

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const response = await mongoose.connection.transaction(
        async (session) => {
          const prior = await GenerationRequest.findOne(key)
            .session(session)
            .lean();
          if (prior) return replay(prior, requestPayloadHash);
          if (quantity > config.MAX_QR_GENERATION_QUANTITY) {
            throw new ApiError(
              400,
              'GENERATION_LIMIT_EXCEEDED',
              'Quantity exceeds the configured generation limit',
            );
          }
          const batch = await reserveBatch(batchId, quantity, session);
          const product = await Product.updateOne(
            { _id: batch.productId, status: 'ACTIVE' },
            { $set: { hasIssuedUnits: true }, $inc: { __v: 1 } },
            { session, timestamps: false },
          );
          if (!product.matchedCount) {
            if (
              !(await Product.exists({ _id: batch.productId }).session(session))
            ) {
              throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
            }
            throw new ApiError(409, 'PRODUCT_INACTIVE', 'Product is inactive');
          }
          const firstUnit = batch.generatedQuantity - quantity + 1;
          const units = Array.from({ length: quantity }, (_, index) => {
            const uniqueToken = generateToken();
            return {
              productId: batch.productId,
              batchId: batch._id,
              unitNumber: firstUnit + index,
              serialNumber: generateSerialNumber(),
              uniqueToken,
              verificationURL: verificationBase + '/verify/' + uniqueToken,
            };
          });
          await ProductUnit.insertMany(units, { session });
          const result = {
            batchId,
            batchNumber: batch.batchNumber,
            requestedQuantity: quantity,
            generatedQuantity: quantity,
            totalGeneratedQuantity: batch.generatedQuantity,
            remainingQuantity: batch.quantity - batch.generatedQuantity,
            batchStatus: batch.status,
          };
          await new GenerationRequest({
            ...key,
            batchId,
            requestPayloadHash,
            requestedQuantity: quantity,
            generationResult: result,
          }).save({ session });
          return { status: 201, result };
        },
      );
      return respond(res, response);
    } catch (error) {
      if (!isRetryableDuplicate(error)) {
        throw error;
      }
      const prior = await GenerationRequest.findOne(key).lean();
      if (prior) return respond(res, replay(prior, requestPayloadHash));
      if (attempt === maxAttempts) {
        throw new ApiError(
          503,
          'GENERATION_RETRY_REQUIRED',
          'Generation could not complete. Retry with the same key',
        );
      }
    }
  }
}

function respond(res, { status, result }) {
  return res
    .status(status)
    .json(
      new ApiResponse(
        'QR authentication records generated successfully',
        result,
      ),
    );
}

async function getUnit(filter) {
  const unit = await ProductUnit.findOne(filter).select('-__v').lean();
  if (!unit)
    throw new ApiError(
      404,
      'QR_NOT_FOUND',
      'QR authentication record not found',
    );
  return unit;
}

export async function getAllQRCodes(req, res) {
  const { page, limit, ...filter } = req.validated.query;
  res.json(
    new ApiResponse(
      'QR records retrieved',
      await paginate(ProductUnit, filter, { page, limit }),
    ),
  );
}

export async function getQRCodeById(req, res) {
  res.json(
    new ApiResponse(
      'QR record retrieved',
      await getUnit({ _id: req.validated.params.id }),
    ),
  );
}

export async function getQRCodesByBatch(req, res) {
  const { batchId } = req.validated.params;
  const { page, limit, ...filter } = req.validated.query;
  if (!(await Batch.exists({ _id: batchId })))
    throw new ApiError(404, 'BATCH_NOT_FOUND', 'Batch not found');
  res.json(
    new ApiResponse(
      'QR records retrieved',
      await paginate(
        ProductUnit,
        { ...filter, batchId },
        { page, limit },
        { unitNumber: 1 },
      ),
    ),
  );
}

export async function getQRCodeBySerialNumber(req, res) {
  res.json(
    new ApiResponse('QR record retrieved', await getUnit(req.validated.params)),
  );
}

async function download(req, res, extension, type, render) {
  const unit = await getUnit({ _id: req.validated.params.id });
  const image = await render(unit.verificationURL);
  res.set('Cache-Control', 'private, no-store');
  res
    .attachment(unit.serialNumber + '.' + extension)
    .type(type)
    .send(image);
}

export function downloadQRCodePNG(req, res) {
  return download(req, res, 'png', 'image/png', generateQRBuffer);
}

export function downloadQRCodeSVG(req, res) {
  return download(req, res, 'svg', 'image/svg+xml', generateQRSVG);
}
