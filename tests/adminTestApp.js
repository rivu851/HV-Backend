import { randomUUID } from 'node:crypto';
import express from 'express';
import mongoose from 'mongoose';
import { afterAll, beforeAll, inject } from 'vitest';
import { validateEnv } from '../config/env.js';
import Category from '../models/Category.js';
import errorMiddleware from '../middlewares/errorMiddleware.js';
import notFoundMiddleware from '../middlewares/notFoundMiddleware.js';
import batchRoutes from '../routes/batchRoutes.js';
import createProductRoutes from '../routes/productRoutes.js';
import createQRRoutes from '../routes/qrRoutes.js';

export const admin = '/api/v1/admin';

export function adminTestConfig(overrides = {}) {
  return validateEnv({
    NODE_ENV: 'test',
    MONGODB_URI:
      inject('replicaSetBase') + '/?replicaSet=hv-tests&directConnection=true',
    VERIFICATION_BASE_URL: 'https://old.example.com/store///',
    JWT_SECRET: 'isolated-test-key-with-more-than-32-characters',
    BCRYPT_SALT_ROUNDS: 10,
    ...overrides,
  });
}

export function useReplicaSet(database, seedLegacy = true) {
  beforeAll(async () => {
    await mongoose.connect(adminTestConfig().MONGODB_URI, { dbName: database });
    if (seedLegacy) {
      await Category.insertMany(
        ['Creatine', 'Custom'].map((name) => ({
          name,
          normalizedName: name.toLowerCase(),
          slug: name.toLowerCase(),
        })),
      );
    }
  });
  afterAll(() => mongoose.disconnect());
}

export function createAdminTestApp(config = adminTestConfig()) {
  const app = express();
  app.use((req, res, next) => {
    req.id = randomUUID();
    res.header('X-Request-ID', req.id);
    next();
  });
  app.use(express.json({ limit: '1mb' }));
  app.use(admin + '/products', createProductRoutes(config));
  app.use(admin + '/batches', batchRoutes);
  app.use(admin + '/qr', createQRRoutes(config));
  app.use(notFoundMiddleware);
  app.use(errorMiddleware);
  return app;
}

export function productFixture(overrides = {}) {
  return {
    name: 'Creatine',
    sku: 'CR-' + randomUUID(),
    category: 'Creatine',
    weight: 100,
    weightUnit: 'g',
    flavour: 'Green Apple',
    ...overrides,
  };
}

export function batchFixture(productId, overrides = {}) {
  return {
    productId,
    batchNumber: 'BATCH-' + randomUUID(),
    manufacturingDate: '2026-11-26',
    expiryDate: '2028-11-26',
    quantity: 1000,
    ...overrides,
  };
}
