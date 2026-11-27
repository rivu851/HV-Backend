import { Router } from 'express';
import {
  getOverview,
  getProductAnalytics,
  getScans,
} from '../controllers/analyticsController.js';
import validate from '../middlewares/validateMiddleware.js';
import {
  analyticsDates,
  analyticsScans,
} from '../validations/analyticsValidation.js';
import { productIdParams } from '../validations/exportValidation.js';

const router = Router();
router.get('/overview', validate({ query: analyticsDates }), getOverview);
router.get(
  '/products/:productId',
  validate({ params: productIdParams, query: analyticsDates }),
  getProductAnalytics,
);
router.get('/scans', validate({ query: analyticsScans }), getScans);
export default router;
