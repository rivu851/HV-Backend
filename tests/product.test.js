import { expect, it } from 'vitest';
import request from 'supertest';
import Product from '../models/Product.js';
import {
  admin,
  batchFixture,
  createAdminTestApp,
  productFixture,
  useReplicaSet,
} from './adminTestApp.js';

useReplicaSet('hv_product_tests');
const api = request(createAdminTestApp());
const path = admin + '/products';

it('creates and retrieves a variant with optional pricing', async () => {
  const variant = productFixture({ sku: 'cr-100-ga', name: ' Creatine ' });
  const {
    body: {
      data: { product: data },
    },
  } = await api.post(path).send(variant).expect(201);
  expect(data).toMatchObject({
    sku: 'CR-100-GA',
    name: 'Creatine',
    status: 'ACTIVE',
  });
  expect(data).not.toHaveProperty('price');
  expect(data).not.toHaveProperty('hasIssuedUnits');
  await api.get(path + '/' + data._id).expect(200);
  const result = await api
    .patch(path + '/' + data._id)
    .send({ price: 0 })
    .expect(200);
  expect(result.body.data.price).toBe(0);
});

it('rejects duplicate normalized SKUs, invalid weights and unsafe fields', async () => {
  const variant = productFixture();
  const {
    body: {
      data: { product: data },
    },
  } = await api.post(path).send(variant).expect(201);
  await api
    .post(path)
    .send({ ...variant, sku: variant.sku.toUpperCase() })
    .expect(409);
  await api
    .post(path)
    .send(productFixture({ weight: 0 }))
    .expect(400);
  await api
    .patch(path + '/' + data._id)
    .send({ hasIssuedUnits: false })
    .expect(400);
  await api
    .patch(path + '/' + data._id)
    .send({ $set: { status: 'INACTIVE' } })
    .expect(400);
});

it('paginates and filters by literal name, category, flavour, and status', async () => {
  for (const name of ['Mix.* A', 'Mix.* B', 'Mix other']) {
    await api
      .post(path)
      .send(productFixture({ name, category: 'Custom' }))
      .expect(201);
  }
  await api
    .post(path)
    .send(
      productFixture({
        name: 'Mix.* C',
        category: 'Custom',
        status: 'INACTIVE',
      }),
    )
    .expect(201);
  await api
    .post(path)
    .send(
      productFixture({ name: 'Mix.* D', category: 'Custom', flavour: 'Juice' }),
    )
    .expect(201);
  const {
    body: { data },
  } = await api
    .get(path)
    .query({
      search: 'Mix.*',
      category: 'Custom',
      flavour: 'Green Apple',
      status: 'ACTIVE',
      limit: 1,
      page: 2,
    })
    .expect(200);
  expect(data.items).toHaveLength(1);
  expect(data.pagination).toEqual({
    page: 2,
    limit: 1,
    total: 2,
    totalPages: 2,
  });
  await api.get(path).query({ limit: 101 }).expect(400);
});

it('deactivates a product without deleting it', async () => {
  const {
    body: {
      data: { product: data },
    },
  } = await api.post(path).send(productFixture()).expect(201);
  await api.patch(path + '/' + data._id + '/deactivate').expect(200);
  const result = await api.get(path + '/' + data._id).expect(200);
  expect(result.body.data.status).toBe('INACTIVE');
  await api.get(path + '/000000000000000000000000').expect(404);
});

it('protects issued identity while allowing description and price edits', async () => {
  const variant = productFixture();
  const product = await Product.create(variant);
  const {
    body: { data: batch },
  } = await api
    .post(admin + '/batches')
    .send(batchFixture(product._id))
    .expect(201);
  await api
    .post(admin + '/qr/generate')
    .set('Idempotency-Key', 'lock-identity')
    .send({ batchId: batch._id, quantity: 1 })
    .expect(201);
  for (const changes of [
    { name: 'New' },
    { sku: 'NEW' },
    { category: 'Custom' },
    { weight: 200 },
    { weightUnit: 'kg' },
    { flavour: 'New' },
  ]) {
    const { body } = await api
      .patch(path + '/' + product._id)
      .send(changes)
      .expect(409);
    expect(body.code).toBe('PRODUCT_IDENTITY_LOCKED');
  }
  await api
    .patch(path + '/' + product._id)
    .send({ name: variant.name, description: 'Updated', price: 20 })
    .expect(200);
});
