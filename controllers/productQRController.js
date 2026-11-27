import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import Product from '../models/Product.js';
import ProductQRCode from '../models/ProductQRCode.js';
import ApiError from '../utils/ApiError.js';
import ApiResponse from '../utils/ApiResponse.js';
import { ensureIndexes } from '../utils/ensureIndexes.js';
import { generateQRBuffer, generateQRSVG } from '../utils/generateQRCode.js';
import { generateToken } from '../utils/generateToken.js';

export function qrMetadata(qr) {
  const path = '/api/v1/admin/products/' + qr.productId + '/qr';
  return {
    id: qr._id,
    productId: qr.productId,
    uniqueToken: qr.uniqueToken,
    serialNumber: qr.serialNumber,
    verificationURL: qr.verificationURL,
    status: qr.status,
    generatedAt: qr.generatedAt,
    scanCount: qr.scanCount,
    firstScannedAt: qr.firstScannedAt,
    lastScannedAt: qr.lastScannedAt,
    previewEndpoint: path + '/preview',
    pngDownloadEndpoint: path + '/png',
    svgDownloadEndpoint: path + '/svg',
    pdfDownloadEndpoint: path + '/pdf',
  };
}

export function createProductQR(productId, config, session) {
  const uniqueToken = generateToken();
  return new ProductQRCode({
    productId,
    uniqueToken,
    serialNumber: 'HV-QR-' + randomUUID(),
    verificationURL:
      config.VERIFICATION_BASE_URL + '/verify/product/' + uniqueToken,
  }).save({ session });
}

export async function withQRIssuance(work) {
  await ensureIndexes(ProductQRCode);
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await mongoose.connection.transaction(work);
    } catch (error) {
      if (
        attempt >= 3 ||
        error?.code !== 11000 ||
        !['uniqueToken', 'serialNumber', 'productId'].some((key) =>
          Object.hasOwn(error.keyPattern ?? {}, key),
        )
      )
        throw error;
    }
  }
}

export async function issueExistingProductQR(productId, config) {
  return withQRIssuance(async (session) => {
    const product = await Product.findById(productId).session(session);
    if (!product)
      throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
    const existing = await ProductQRCode.findOne({ productId }).session(
      session,
    );
    if (existing) return { qr: existing, created: false };
    await Product.updateOne(
      { _id: productId },
      { $set: { hasProductQR: true }, $inc: { __v: 1 } },
      { session, timestamps: false },
    );
    return {
      qr: await createProductQR(productId, config, session),
      created: true,
    };
  });
}

export const getProductQR = async (productId) => {
  const qr = await ProductQRCode.findOne({ productId }).lean();
  if (!qr || !(await Product.exists({ _id: productId })))
    throw new ApiError(404, 'QR_NOT_FOUND', 'Product QR not found');
  return qr;
};

export async function generateProductQR(req, res, config) {
  const { qr, created } = await issueExistingProductQR(
    req.validated.params.productId,
    config,
  );
  res
    .status(created ? 201 : 200)
    .json(new ApiResponse('Permanent product QR retrieved', qrMetadata(qr)));
}

export async function readProductQR(req, res) {
  const qr = await getProductQR(req.validated.params.productId);
  res.json(new ApiResponse('Permanent product QR retrieved', qrMetadata(qr)));
}

export async function setProductQRStatus(req, res, status) {
  const existing = await getProductQR(req.validated.params.productId);
  const qr = await ProductQRCode.findByIdAndUpdate(
    existing._id,
    { $set: { status } },
    { returnDocument: 'after', runValidators: true },
  );
  res.json(new ApiResponse('Product QR status updated', qrMetadata(qr)));
}

export async function renderProductQR(
  req,
  res,
  config,
  format,
  inline = false,
) {
  const qr = await getProductQR(req.validated.params.productId);
  const renderer = format === 'svg' ? generateQRSVG : generateQRBuffer;
  const image = await renderer(qr.verificationURL, config.QR_IMAGE_WIDTH);
  res.set(
    'Content-Disposition',
    (inline ? 'inline' : 'attachment') +
      '; filename="' +
      qr.serialNumber +
      '.' +
      format +
      '"',
  );
  res.type(format === 'svg' ? 'image/svg+xml' : 'image/png').send(image);
}
