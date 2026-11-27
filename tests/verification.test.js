import { createHash, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { expect, it } from 'vitest';
import ProductQRCode from '../models/ProductQRCode.js';
import ScanHistory from '../models/ScanHistory.js';
import { useReplicaSet } from './adminTestApp.js';
import {
  adminRoot,
  apiRoot,
  bearer,
  categoryAs,
  loginAs,
  masterApp,
  productAs,
  testAdmin,
} from './masterTestApp.js';

useReplicaSet('hv_verification_tests', false);

it('serves an allow-listed public product view and reports invalid and inactive states', async () => {
  const { api, config } = masterApp();
  const token = await loginAs(api, await testAdmin(config));
  const category = await categoryAs(api, token);
  const { product, qrCode } = await productAs(api, token, category._id, {
    nutritionFacts: [{ name: 'Provided nutrient', amount: 10, unit: 'mg' }],
  });
  const path = apiRoot + '/verify/product/' + qrCode.uniqueToken;
  const read = await api
    .get(path)
    .expect(200)
    .expect('Cache-Control', 'no-store');
  expect(read.body.data).toMatchObject({
    verificationStatus: 'REGISTERED_PRODUCT',
    product: {
      name: product.name,
      category: category.name,
      nutritionFacts: [{ name: 'Provided nutrient', amount: 10, unit: 'mg' }],
    },
  });
  for (const field of ['_id', 'hasProductQR', 'categoryId', '__v'])
    expect(read.body.data.product).not.toHaveProperty(field);
  expect(read.body.data.verification).not.toHaveProperty('uniqueToken');
  await api.get(apiRoot + '/verify/product/invalid').expect(400);
  await api.get(apiRoot + '/verify/product/' + 'f'.repeat(32)).expect(404);
  await api
    .patch(adminRoot + '/products/' + product.id + '/deactivate')
    .set('Authorization', bearer(token))
    .expect(200);
  expect((await api.get(path).expect(200)).body.data.verificationStatus).toBe(
    'PRODUCT_INACTIVE',
  );
  await api
    .post(path + '/scan')
    .send({})
    .expect(409);
  await api
    .patch(adminRoot + '/products/' + product.id + '/reactivate')
    .set('Authorization', bearer(token))
    .expect(200);
  expect((await api.get(path).expect(200)).body.data.verificationStatus).toBe(
    'REGISTERED_PRODUCT',
  );
  expect((await ProductQRCode.findById(qrCode.id)).scanCount).toBe(0);
});

it('atomically records concurrent scans, deduplicates retries and rolls back failed history writes', async () => {
  const { api, config } = masterApp();
  const token = await loginAs(api, await testAdmin(config));
  const category = await categoryAs(api, token);
  const { qrCode } = await productAs(api, token, category._id);
  const path = apiRoot + '/verify/product/' + qrCode.uniqueToken + '/scan';
  const eventId = randomUUID();
  const duplicate = await Promise.all(
    Array.from({ length: 4 }, () => api.post(path).send({ eventId })),
  );
  expect(duplicate.map(({ status }) => status).sort()).toEqual([
    200, 200, 200, 201,
  ]);
  await Promise.all(
    Array.from({ length: 10 }, () =>
      api.post(path).send({ eventId: randomUUID() }).expect(201),
    ),
  );
  await ScanHistory.updateOne(
    {
      qrCodeId: qrCode.id,
      eventHash: createHash('sha256').update(eventId).digest('hex'),
    },
    { scannedAt: new Date(Date.now() - 660000) },
    { overwriteImmutable: true },
  );
  await api.post(path).send({ eventId }).expect(201);
  const db = mongoose.connection.db;
  await db.command({
    collMod: ScanHistory.collection.name,
    validator: { invalid: { $exists: true } },
  });
  try {
    await api.post(path).send({}).expect(500);
  } finally {
    await db.command({ collMod: ScanHistory.collection.name, validator: {} });
  }
  const stored = await ProductQRCode.findById(qrCode.id).lean();
  expect(stored.scanCount).toBe(12);
  expect(stored.lastScannedAt.getTime()).toBeGreaterThanOrEqual(
    stored.firstScannedAt.getTime(),
  );
  expect(await ScanHistory.countDocuments({ qrCodeId: qrCode.id })).toBe(12);
});
