import { Router } from 'express';
import {
  createProduct,
  deactivateProduct,
  getAllProducts,
  getProductById,
  reactivateProduct,
  updateProduct,
} from '../controllers/productController.js';
import validate from '../middlewares/validateMiddleware.js';
import {
  idParams,
  productBody,
  productPatch,
  productQuery,
} from '../validations/productValidation.js';

export default function createProductRoutes(config) {
  const router = Router();
  router.post('/', validate({ body: productBody }), (req, res) =>
    createProduct(req, res, config),
  );
  router.get('/', validate({ query: productQuery }), getAllProducts);
  router.patch(
    '/:id/deactivate',
    validate({ params: idParams }),
    deactivateProduct,
  );
  router.patch(
    '/:id/reactivate',
    validate({ params: idParams }),
    reactivateProduct,
  );
  router.get('/:id', validate({ params: idParams }), getProductById);
  router.patch(
    '/:id',
    validate({ params: idParams, body: productPatch }),
    updateProduct,
  );
  return router;
}
