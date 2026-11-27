import { Router } from 'express';
import {
  generateBulkQR,
  getAllQRCodes,
  getQRCodeById,
  getQRCodesByBatch,
  getQRCodeBySerialNumber,
  downloadQRCodePNG,
  downloadQRCodeSVG,
} from '../controllers/qrController.js';
import validate from '../middlewares/validateMiddleware.js';
import asyncHandler from '../utils/asyncHandler.js';
import { idParams } from '../validations/productValidation.js';
import {
  batchParams,
  batchQRQuery,
  generationBody,
  generationHeaders,
  qrQuery,
  serialParams,
} from '../validations/qrValidation.js';

export default function createQRRoutes(config) {
  const router = Router();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  router.post(
    '/generate',
    validate({ body: generationBody, headers: generationHeaders }),
    asyncHandler((req, res) => generateBulkQR(req, res, config)),
  );
  router.get('/', validate({ query: qrQuery }), asyncHandler(getAllQRCodes));
  router.get(
    '/batch/:batchId',
    validate({ params: batchParams, query: batchQRQuery }),
    asyncHandler(getQRCodesByBatch),
  );
  router.get(
    '/serial/:serialNumber',
    validate({ params: serialParams }),
    asyncHandler(getQRCodeBySerialNumber),
  );
  router.get(
    '/:id/png',
    validate({ params: idParams }),
    asyncHandler(downloadQRCodePNG),
  );
  router.get(
    '/:id/svg',
    validate({ params: idParams }),
    asyncHandler(downloadQRCodeSVG),
  );
  router.get(
    '/:id',
    validate({ params: idParams }),
    asyncHandler(getQRCodeById),
  );
  return router;
}
