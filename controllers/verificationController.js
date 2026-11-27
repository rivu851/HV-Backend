import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import ProductQRCode from '../models/ProductQRCode.js';
import ScanHistory from '../models/ScanHistory.js';
import ApiError from '../utils/ApiError.js';
import ApiResponse from '../utils/ApiResponse.js';
import { ensureIndexes } from '../utils/ensureIndexes.js';

const publicFields = [
  'name',
  'brand',
  'sku',
  'description',
  'shortDescription',
  'weight',
  'weightUnit',
  'flavour',
  'price',
  'ingredients',
  'benefits',
  'nutritionFacts',
  'usageInstructions',
  'warnings',
  'imageUrls',
  'servingsPerContainer',
  'servingSize',
];
const defaults = {
  brand: 'HV Nutrition',
  ingredients: [],
  benefits: [],
  nutritionFacts: [],
  warnings: [],
  imageUrls: [],
};
const dedupWindowMs = 10 * 60 * 1000;

async function lookupProduct(token, session) {
  const qr = await ProductQRCode.findOne({ uniqueToken: token })
    .session(session ?? null)
    .lean();
  if (!qr)
    throw new ApiError(404, 'INVALID_CODE', 'Verification code not found');
  const fields = [...publicFields, 'category', 'categoryId', 'status'].join(
    ' ',
  );
  const product = await Product.findById(qr.productId)
    .select(fields)
    .session(session ?? null)
    .lean();
  if (!product)
    throw new ApiError(404, 'INVALID_CODE', 'Verification code not found');
  const status =
    qr.status === 'DISABLED'
      ? 'QR_DISABLED'
      : product.status === 'ACTIVE'
        ? 'REGISTERED_PRODUCT'
        : 'PRODUCT_INACTIVE';
  return { qr, product, status };
}

export async function verifyProduct(req, res) {
  const { qr, product, status } = await lookupProduct(
    req.validated.params.token,
  );
  if (status !== 'REGISTERED_PRODUCT') {
    return res.json(
      new ApiResponse('Product verification is unavailable', {
        verificationStatus: status,
      }),
    );
  }
  const category = product.categoryId
    ? await Category.findById(product.categoryId).select('name').lean()
    : null;
  const details = Object.fromEntries(
    publicFields
      .filter((key) => Object.hasOwn(product, key))
      .map((key) => [key, product[key]]),
  );
  return res.json(
    new ApiResponse('Product information retrieved', {
      verificationStatus: status,
      product: {
        ...defaults,
        ...details,
        category: category?.name ?? product.category,
      },
      verification: { serialNumber: qr.serialNumber, status: qr.status },
    }),
  );
}

export async function recordScan(req, res) {
  const { token } = req.validated.params;
  const { eventId } = req.validated.body;
  const eventHash =
    eventId && createHash('sha256').update(eventId).digest('hex');
  await ensureIndexes(ScanHistory);
  const recorded = await mongoose.connection.transaction(async (session) => {
    const { qr, status } = await lookupProduct(token, session);
    if (status !== 'REGISTERED_PRODUCT')
      throw new ApiError(409, status, 'This scan cannot be recorded');
    const now = new Date();
    if (eventHash) {
      const recent = await ScanHistory.exists({
        qrCodeId: qr._id,
        eventHash,
        scannedAt: { $gte: new Date(now.getTime() - dedupWindowMs) },
      }).session(session);
      if (recent) return false;
    }
    // Concurrent transactions that read the same snapshot must all write this QR.
    // MongoDB retries the losing writer against the committed scan history.
    await ProductQRCode.updateOne(
      { _id: qr._id, status: 'ACTIVE' },
      [
        {
          $set: {
            scanCount: { $add: [{ $ifNull: ['$scanCount', 0] }, 1] },
            firstScannedAt: { $ifNull: ['$firstScannedAt', now] },
            lastScannedAt: { $max: ['$lastScannedAt', now] },
          },
        },
      ],
      { session, updatePipeline: true },
    );
    const userAgent = req.get('User-Agent')?.slice(0, 256);
    await new ScanHistory({
      qrCodeId: qr._id,
      productId: qr.productId,
      scannedAt: now,
      requestId: req.id,
      userAgent,
      eventHash,
    }).save({ session });
    return true;
  });
  res.status(recorded ? 201 : 200).json(
    new ApiResponse(recorded ? 'Scan recorded' : 'Scan already recorded', {
      recorded,
    }),
  );
}
