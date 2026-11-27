import { expect, it } from 'vitest';
import request from 'supertest';
import ProductUnit from '../models/ProductUnit.js';
import {
  admin,
  batchFixture,
  createAdminTestApp,
  productFixture,
  useReplicaSet,
} from './adminTestApp.js';

useReplicaSet('hv_batch_tests');
const api = request(createAdminTestApp());
const path = admin + '/batches';

async function createProduct(overrides) {
  const {
    body: {
      data: { product },
    },
  } = await api
    .post(admin + '/products')
    .send(productFixture(overrides))
    .expect(201);
  return product._id;
}

it('creates and retrieves a batch and supports filters', async () => {
  const productId = await createProduct();
  const {
    body: { data },
  } = await api.post(path).send(batchFixture(productId)).expect(201);
  expect(data).toMatchObject({
    productId,
    quantity: 1000,
    generatedQuantity: 0,
    status: 'CREATED',
  });
  await api.get(path + '/' + data._id).expect(200);
  const result = await api
    .get(path)
    .query({ productId, limit: 1, status: 'CREATED' })
    .expect(200);
  expect(result.body.data.items).toHaveLength(1);
});

it('rejects malformed, missing, and inactive product references', async () => {
  await api.post(path).send(batchFixture('bad-id')).expect(400);
  await api
    .post(path)
    .send(batchFixture('000000000000000000000000'))
    .expect(404);
  const inactive = await createProduct({ status: 'INACTIVE' });
  await api.post(path).send(batchFixture(inactive)).expect(409);
});

it('enforces unique batch numbers per product', async () => {
  const productId = await createProduct();
  const batch = batchFixture(productId);
  await api.post(path).send(batch).expect(201);
  await api.post(path).send(batch).expect(409);
  await api
    .post(path)
    .send({ ...batch, productId: await createProduct() })
    .expect(201);
});

it('rejects invalid quantities and expiry dates', async () => {
  const productId = await createProduct();
  for (const changes of [
    { quantity: 0 },
    { quantity: 2.5 },
    { expiryDate: '2026-11-25' },
    { expiryDate: '2028-02-30' },
  ]) {
    await api.post(path).send(batchFixture(productId, changes)).expect(400);
  }
});

it('summarizes manufactured, issued, remaining, active, and revoked units', async () => {
  const productId = await createProduct();
  const {
    body: { data: batch },
  } = await api
    .post(path)
    .send(batchFixture(productId, { quantity: 5 }))
    .expect(201);
  await api
    .post(admin + '/qr/generate')
    .set('Idempotency-Key', 'summary')
    .send({ batchId: batch._id, quantity: 3 })
    .expect(201);
  await ProductUnit.updateOne(
    { batchId: batch._id, unitNumber: 1 },
    { status: 'ACTIVE' },
  );
  await ProductUnit.updateOne(
    { batchId: batch._id, unitNumber: 2 },
    { status: 'REVOKED' },
  );
  const {
    body: { data },
  } = await api.get(path + '/' + batch._id + '/summary').expect(200);
  expect(data).toEqual({
    batchId: batch._id,
    quantity: 5,
    generatedQuantity: 3,
    remainingQuantity: 2,
    activeQuantity: 1,
    revokedQuantity: 1,
    status: 'PARTIALLY_GENERATED',
  });
});
