import { Router } from 'express';
import requireAdmin from '../middlewares/adminMiddleware.js';
import authenticate from '../middlewares/authMiddleware.js';
import analyticsRoutes from './analyticsRoutes.js';
import createAuthRoutes from './authRoutes.js';
import batchRoutes from './batchRoutes.js';
import catalogRoutes from './catalogRoutes.js';
import categoryRoutes from './categoryRoutes.js';
import createExportRoutes from './exportRoutes.js';
import healthRoutes from './healthRoutes.js';
import productImageRoutes from './productImageRoutes.js';
import createProductQRRoutes from './productQRRoutes.js';
import createProductRoutes from './productRoutes.js';
import createQRRoutes from './qrRoutes.js';
import createVerificationRoutes from './verificationRoutes.js';

export default function createApiRoutes(config) {
  const router = Router();
  const admin = Router();
  router.use(healthRoutes);
  router.use('/catalog', catalogRoutes);
  router.use('/auth', createAuthRoutes(config));
  router.use('/verify', createVerificationRoutes());
  admin.use('/categories', categoryRoutes);
  admin.use('/product-images', productImageRoutes);
  admin.use(
    '/products',
    createProductQRRoutes(config),
    createProductRoutes(config),
  );
  admin.use('/batches', batchRoutes);
  admin.use('/qr', createExportRoutes(config), createQRRoutes(config));
  admin.use('/analytics', analyticsRoutes);
  router.use('/admin', authenticate(config), requireAdmin, admin);
  return router;
}
