import { Router } from 'express';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import ApiResponse from '../utils/ApiResponse.js';

const router = Router();

router.get('/', async (_req, res) => {
  const categories = await Category.find({ status: 'ACTIVE' })
    .select('name slug description')
    .sort({ name: 1, _id: 1 })
    .lean();
  const products = await Product.find({
    status: 'ACTIVE',
    $or: [
      { categoryId: { $in: categories.map((category) => category._id) } },
      {
        categoryId: null,
        category: { $in: categories.map((category) => category.name) },
      },
    ],
  })
    .select(
      'name sku category categoryId brand weight weightUnit flavour price description shortDescription benefits usageInstructions nutritionFacts servingsPerContainer imageUrls',
    )
    .sort({ _id: -1 })
    .lean();

  res.set('Cache-Control', 'no-store');
  res.json(new ApiResponse('Catalog retrieved', { categories, products }));
});

export default router;
