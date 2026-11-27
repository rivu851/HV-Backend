import { Router } from 'express';
import {
  createCategory,
  deactivateCategory,
  getAllCategories,
  getCategoryById,
  updateCategory,
} from '../controllers/categoryController.js';
import validate from '../middlewares/validateMiddleware.js';
import {
  categoryBody,
  categoryPatch,
  categoryQuery,
} from '../validations/categoryValidation.js';
import { idParams } from '../validations/productValidation.js';

const router = Router();
router.post('/', validate({ body: categoryBody }), createCategory);
router.get('/', validate({ query: categoryQuery }), getAllCategories);
router.patch(
  '/:id/deactivate',
  validate({ params: idParams }),
  deactivateCategory,
);
router.get('/:id', validate({ params: idParams }), getCategoryById);
router.patch(
  '/:id',
  validate({ params: idParams, body: categoryPatch }),
  updateCategory,
);
export default router;
