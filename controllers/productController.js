import Category from '../models/Category.js';
import Product, { identityFields } from '../models/Product.js';
import ApiError from '../utils/ApiError.js';
import ApiResponse from '../utils/ApiResponse.js';
import { ensureIndexes } from '../utils/ensureIndexes.js';
import { paginate } from '../utils/paginate.js';
import { nameKey } from '../validations/categoryValidation.js';
import {
  createProductQR,
  qrMetadata,
  withQRIssuance,
} from './productQRController.js';

const notFound = () =>
  new ApiError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
const sortOrders = {
  newest: { _id: -1 },
  oldest: { _id: 1 },
  name: { name: 1, _id: 1 },
  sku: { sku: 1 },
  weight: { weight: 1, _id: 1 },
  price: { price: 1, _id: 1 },
};

async function resolveCategory(input, session) {
  const { categoryId, category, ...data } = input;
  if (!categoryId && !category) return data;
  const filter = categoryId
    ? { _id: categoryId }
    : { normalizedName: nameKey(category) };
  const match = session
    ? await Category.findOneAndUpdate(
        { ...filter, status: 'ACTIVE' },
        { $inc: { __v: 1 } },
        { session, timestamps: false },
      )
    : await Category.findOne(filter);
  if (!match) {
    if (session && (await Category.exists(filter).session(session))) {
      throw new ApiError(409, 'CATEGORY_INACTIVE', 'Category is inactive');
    }
    throw new ApiError(404, 'CATEGORY_NOT_FOUND', 'Category not found');
  }
  if (match.status !== 'ACTIVE')
    throw new ApiError(409, 'CATEGORY_INACTIVE', 'Category is inactive');
  return { ...data, category: match.name, categoryId: match._id };
}

export async function createProduct(req, res, config) {
  await Promise.all([ensureIndexes(Product), ensureIndexes(Category)]);
  const { product, qrCode } = await withQRIssuance(async (session) => {
    const data = await resolveCategory(req.validated.body, session);
    const doc = await new Product({ ...data, hasProductQR: true }).save({
      session,
    });
    const qr = await createProductQR(doc._id, config, session);
    const product = doc.toObject();
    delete product.hasIssuedUnits;
    delete product.hasProductQR;
    delete product.__v;
    product.id = String(doc._id);
    return { product, qrCode: qrMetadata(qr) };
  });
  res
    .status(201)
    .json(new ApiResponse('Product created successfully', { product, qrCode }));
}

export async function getAllProducts(req, res) {
  const { page, limit, search, sort, ...filter } = req.validated.query;
  if (search) {
    const pattern = { $regex: RegExp.escape(search), $options: 'i' };
    filter.$or = [{ name: pattern }, { sku: pattern }];
  }
  res.json(
    new ApiResponse(
      'Products retrieved',
      await paginate(Product, filter, { page, limit }, sortOrders[sort]),
    ),
  );
}

export async function getProductById(req, res) {
  const product = await Product.findById(req.validated.params.id)
    .select('-__v')
    .lean();
  if (!product) throw notFound();
  res.json(new ApiResponse('Product retrieved', product));
}

export async function updateProduct(req, res) {
  await ensureIndexes(Product);
  const id = req.validated.params.id;
  const changes = await resolveCategory(req.validated.body);
  const identity = Object.fromEntries(
    identityFields
      .filter((key) => key in changes)
      .map((key) => [key, changes[key]]),
  );
  const filter = { _id: id };
  if (Object.keys(identity).length > 0) {
    filter.$or = [
      { hasIssuedUnits: { $ne: true }, hasProductQR: { $ne: true } },
      identity,
    ];
  }
  const product = await Product.findOneAndUpdate(
    filter,
    { $set: changes },
    { returnDocument: 'after', runValidators: true },
  )
    .select('-__v')
    .lean();
  if (!product) {
    if (!(await Product.exists({ _id: id }))) throw notFound();
    throw new ApiError(
      409,
      'PRODUCT_IDENTITY_LOCKED',
      'Issued product identity cannot be changed',
    );
  }
  res.json(new ApiResponse('Product updated', product));
}

async function setProductStatus(req, res, status, message) {
  const product = await Product.findByIdAndUpdate(
    req.validated.params.id,
    { $set: { status } },
    { returnDocument: 'after' },
  )
    .select('-__v')
    .lean();
  if (!product) throw notFound();
  res.json(new ApiResponse(message, product));
}

export const deactivateProduct = (req, res) =>
  setProductStatus(req, res, 'INACTIVE', 'Product deactivated');
export const reactivateProduct = (req, res) =>
  setProductStatus(req, res, 'ACTIVE', 'Product reactivated');
