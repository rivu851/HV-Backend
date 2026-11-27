import Category from '../models/Category.js';
import Product from '../models/Product.js';
import ProductQRCode from '../models/ProductQRCode.js';
import ApiError from '../utils/ApiError.js';
import { generatePDF } from '../utils/generatePDF.js';

async function labels(entries, config) {
  const total = entries.reduce((sum, { copies }) => sum + copies, 0);
  if (total > config.MAX_PDF_LABEL_COPIES)
    throw new ApiError(
      400,
      'PDF_COPY_LIMIT',
      'The requested label count exceeds the export limit',
    );
  const ids = entries.map(({ productId }) => productId);
  const [products, codes] = await Promise.all([
    Product.find({ _id: { $in: ids } })
      .select('name sku category categoryId weight weightUnit flavour')
      .lean(),
    ProductQRCode.find({ productId: { $in: ids } })
      .select('productId serialNumber verificationURL')
      .lean(),
  ]);
  if (products.length !== ids.length || codes.length !== ids.length) {
    throw new ApiError(
      404,
      'QR_NOT_FOUND',
      'A requested product or product QR was not found',
    );
  }
  const categories = await Category.find({
    _id: {
      $in: products.flatMap(({ categoryId }) =>
        categoryId ? [categoryId] : [],
      ),
    },
  })
    .select('name')
    .lean();
  const categoryNames = new Map(
    categories.map(({ _id, name }) => [String(_id), name]),
  );
  const productById = new Map(
    products.map((product) => [String(product._id), product]),
  );
  const qrByProduct = new Map(
    codes.map((code) => [String(code.productId), code]),
  );
  return entries.map(({ productId, copies }) => {
    const product = productById.get(productId);
    return {
      ...product,
      category:
        categoryNames.get(String(product.categoryId)) ?? product.category,
      ...qrByProduct.get(productId),
      copies,
    };
  });
}

export async function downloadProductPDF(req, res, config) {
  const { copies, ...dimensions } = req.validated.query;
  const entries = await labels(
    [{ productId: req.validated.params.productId, copies }],
    config,
  );
  res.attachment(entries[0].serialNumber + '.pdf').type('application/pdf');
  await generatePDF(entries, dimensions, res);
}

export async function exportProductsPDF(req, res, config) {
  const { products, ...dimensions } = req.validated.body;
  const entries = await labels(products, config);
  res.attachment('HV-Nutrition-QR-labels.pdf').type('application/pdf');
  await generatePDF(entries, dimensions, res);
}
