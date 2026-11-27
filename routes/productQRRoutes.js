import { Router } from 'express';
import { downloadProductPDF } from '../controllers/exportController.js';
import {
  generateProductQR,
  readProductQR,
  renderProductQR,
  setProductQRStatus,
} from '../controllers/productQRController.js';
import validate from '../middlewares/validateMiddleware.js';
import {
  productIdParams,
  singlePDFQuery,
} from '../validations/exportValidation.js';

export default function createProductQRRoutes(config) {
  const router = Router();
  const params = validate({ params: productIdParams });
  router.post('/:productId/qr/generate', params, (req, res) =>
    generateProductQR(req, res, config),
  );
  router.get('/:productId/qr/preview', params, (req, res) =>
    renderProductQR(req, res, config, 'png', true),
  );
  router.get('/:productId/qr/png', params, (req, res) =>
    renderProductQR(req, res, config, 'png'),
  );
  router.get('/:productId/qr/svg', params, (req, res) =>
    renderProductQR(req, res, config, 'svg'),
  );
  router.get(
    '/:productId/qr/pdf',
    validate({ params: productIdParams, query: singlePDFQuery }),
    (req, res) => downloadProductPDF(req, res, config),
  );
  router.patch('/:productId/qr/disable', params, (req, res) =>
    setProductQRStatus(req, res, 'DISABLED'),
  );
  router.patch('/:productId/qr/enable', params, (req, res) =>
    setProductQRStatus(req, res, 'ACTIVE'),
  );
  router.get('/:productId/qr', params, readProductQR);
  return router;
}
