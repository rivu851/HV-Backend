import { Router } from 'express';
import {
  recordScan,
  verifyProduct,
} from '../controllers/verificationController.js';
import { createLimiter } from '../middlewares/rateLimitMiddleware.js';
import validate from '../middlewares/validateMiddleware.js';
import {
  scanBody,
  verificationParams,
} from '../validations/verificationValidation.js';

export default function createVerificationRoutes() {
  const router = Router();
  router.use('/product', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.get(
    '/product/:token',
    validate({ params: verificationParams }),
    verifyProduct,
  );
  router.post(
    '/product/:token/scan',
    createLimiter(60000, 120),
    validate({ params: verificationParams, body: scanBody }),
    recordScan,
  );
  return router;
}
