import Category from '../models/Category.js';
import ApiError from '../utils/ApiError.js';
import ApiResponse from '../utils/ApiResponse.js';
import { ensureIndexes } from '../utils/ensureIndexes.js';
import { paginate } from '../utils/paginate.js';
import { nameKey, slugify } from '../validations/categoryValidation.js';

const notFound = () =>
  new ApiError(404, 'CATEGORY_NOT_FOUND', 'Category not found');

export async function createCategory(req, res) {
  await ensureIndexes(Category);
  const { name, slug = slugify(name), ...details } = req.validated.body;
  if (!slug) throw new ApiError(400, 'INVALID_SLUG', 'Provide a category slug');
  const category = await Category.create({
    name,
    slug,
    normalizedName: nameKey(name),
    ...details,
  });
  const data = category.toObject();
  delete data.normalizedName;
  delete data.__v;
  res.status(201).json(new ApiResponse('Category created', data));
}

export async function getAllCategories(req, res) {
  const { page, limit, search, status } = req.validated.query;
  const filter = status ? { status } : {};
  if (search) filter.name = { $regex: RegExp.escape(search), $options: 'i' };
  res.json(
    new ApiResponse(
      'Categories retrieved',
      await paginate(Category, filter, { page, limit }),
    ),
  );
}

export async function getCategoryById(req, res) {
  const data = await Category.findById(req.validated.params.id)
    .select('-__v')
    .lean();
  if (!data) throw notFound();
  res.json(new ApiResponse('Category retrieved', data));
}

async function saveCategory(req, res, details, message) {
  await ensureIndexes(Category);
  const data = await Category.findByIdAndUpdate(
    req.validated.params.id,
    { $set: details },
    { returnDocument: 'after', runValidators: true },
  )
    .select('-__v')
    .lean();
  if (!data) throw notFound();
  res.json(new ApiResponse(message, data));
}

export function updateCategory(req, res) {
  const details = { ...req.validated.body };
  if (details.name) details.normalizedName = nameKey(details.name);
  return saveCategory(req, res, details, 'Category updated');
}

export function deactivateCategory(req, res) {
  return saveCategory(req, res, { status: 'INACTIVE' }, 'Category deactivated');
}
