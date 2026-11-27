import { Router } from 'express';
import { exportProductsPDF } from '../controllers/exportController.js';
import validate from '../middlewares/validateMiddleware.js';
import { bulkPDFBody } from '../validations/exportValidation.js';

export default function createExportRoutes(config) {
  const router = Router();
  router.post('/export/pdf', validate({ body: bulkPDFBody }), (req, res) =>
    exportProductsPDF(req, res, config),
  );
  return router;
}
