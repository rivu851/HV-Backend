import mongoose from 'mongoose';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import ProductQRCode from '../models/ProductQRCode.js';
import ScanHistory from '../models/ScanHistory.js';
import ApiError from '../utils/ApiError.js';
import ApiResponse from '../utils/ApiResponse.js';

function scanFilter({ from, to, productId }) {
  const filter = {};
  if (productId) filter.productId = new mongoose.Types.ObjectId(productId);
  if (from || to) {
    filter.scannedAt = { ...(from && { $gte: from }), ...(to && { $lt: to }) };
  }
  return filter;
}

const scanFields = { _id: 1, qrCodeId: 1, productId: 1, scannedAt: 1 };
const latest = { scannedAt: -1, _id: -1 };

async function scanSummary(filter) {
  const [result] = await ScanHistory.aggregate([
    { $match: filter },
    {
      $facet: {
        totals: [
          {
            $group: {
              _id: null,
              totalScans: { $sum: 1 },
              firstScannedAt: { $min: '$scannedAt' },
              lastScannedAt: { $max: '$scannedAt' },
            },
          },
        ],
        dailyScans: [
          {
            $group: {
              _id: {
                $dateTrunc: {
                  date: '$scannedAt',
                  unit: 'day',
                  timezone: 'UTC',
                },
              },
              scans: { $sum: 1 },
            },
          },
          { $sort: { _id: -1 } },
          { $limit: 366 },
          { $project: { _id: 0, date: '$_id', scans: 1 } },
        ],
        mostScannedProducts: [
          { $group: { _id: '$productId', scans: { $sum: 1 } } },
          { $sort: { scans: -1, _id: 1 } },
          { $limit: 10 },
          {
            $lookup: {
              from: Product.collection.name,
              localField: '_id',
              foreignField: '_id',
              as: 'product',
            },
          },
          {
            $project: {
              _id: 0,
              productId: '$_id',
              scans: 1,
              name: { $first: '$product.name' },
              sku: { $first: '$product.sku' },
            },
          },
        ],
      },
    },
  ]);
  const totals = result?.totals[0];
  const recentScans = await ScanHistory.find(filter)
    .select(scanFields)
    .sort(latest)
    .limit(10)
    .lean();
  return {
    totalScans: totals?.totalScans ?? 0,
    firstScannedAt: totals?.firstScannedAt ?? null,
    lastScannedAt: totals?.lastScannedAt ?? null,
    dailyScans: result?.dailyScans ?? [],
    mostScannedProducts: result?.mostScannedProducts ?? [],
    recentScans,
  };
}

async function statusCounts(model) {
  const counts = await model.aggregate([
    { $group: { _id: '$status', count: { $sum: 1 } } },
  ]);
  return Object.fromEntries(counts.map(({ _id, count }) => [_id, count]));
}

export async function getOverview(req, res) {
  const [totalCategories, products, codes, scans] = await Promise.all([
    Category.countDocuments(),
    statusCounts(Product),
    statusCounts(ProductQRCode),
    scanSummary(scanFilter(req.validated.query)),
  ]);
  const activeProducts = products.ACTIVE ?? 0;
  const inactiveProducts = products.INACTIVE ?? 0;
  const activeQRs = codes.ACTIVE ?? 0;
  const disabledQRs = codes.DISABLED ?? 0;
  res.json(
    new ApiResponse('Analytics overview retrieved', {
      totalCategories,
      totalProducts: activeProducts + inactiveProducts,
      activeProducts,
      inactiveProducts,
      totalQRs: activeQRs + disabledQRs,
      activeQRs,
      disabledQRs,
      ...scans,
    }),
  );
}

export async function getProductAnalytics(req, res) {
  const { productId } = req.validated.params;
  const [product, qr] = await Promise.all([
    Product.findById(productId).select('name sku status').lean(),
    ProductQRCode.findOne({ productId })
      .select('serialNumber status scanCount firstScannedAt lastScannedAt')
      .lean(),
  ]);
  if (!product)
    throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
  const scans = await scanSummary(
    scanFilter({ ...req.validated.query, productId }),
  );
  res.json(
    new ApiResponse('Product analytics retrieved', { product, qr, ...scans }),
  );
}

export async function getScans(req, res) {
  const { page, limit, ...query } = req.validated.query;
  const filter = scanFilter(query);
  const [items, total] = await Promise.all([
    ScanHistory.find(filter)
      .select(scanFields)
      .sort(latest)
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    ScanHistory.countDocuments(filter),
  ]);
  res.json(
    new ApiResponse('Scan history retrieved', {
      items,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    }),
  );
}
