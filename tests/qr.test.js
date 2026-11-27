import { randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import jsQR from 'jsqr';
import mongoose from 'mongoose';
import { PNG } from 'pngjs';
import request from 'supertest';
import { expect, it, vi } from 'vitest';
import createApp from '../app.js';
import Batch from '../models/Batch.js';
import GenerationRequest from '../models/GenerationRequest.js';
import Product from '../models/Product.js';
import ProductUnit from '../models/ProductUnit.js';
import { generateQRDataURL } from '../utils/generateQRCode.js';
import { generateSerialNumber } from '../utils/generateSerialNumber.js';
import * as tokens from '../utils/generateToken.js';
import {
  admin,
  adminTestConfig,
  batchFixture,
  createAdminTestApp,
  productFixture,
  useReplicaSet,
} from './adminTestApp.js';

useReplicaSet('hv_qr_tests');
const path = admin + '/qr';
const api = request(createAdminTestApp());

async function createBatch(quantity) {
  const {
    body: {
      data: { product },
    },
  } = await api
    .post(admin + '/products')
    .send(productFixture())
    .expect(201);
  const {
    body: { data: batch },
  } = await api
    .post(admin + '/batches')
    .send(batchFixture(product._id, { quantity }))
    .expect(201);
  return batch;
}

function generate(batchId, quantity, key = randomUUID(), client = api) {
  return client
    .post(path + '/generate')
    .set('Idempotency-Key', key)
    .send({ batchId, quantity });
}

function decodePNG(buffer) {
  const png = PNG.sync.read(buffer);
  expect(png.width).toBe(600);
  expect(png.height).toBe(600);
  return jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data;
}

it('produces independent 128-bit hex tokens and filename-safe serial numbers', () => {
  const generatedTokens = Array.from({ length: 1000 }, () =>
    tokens.generateToken(),
  );
  const serials = Array.from({ length: 1000 }, () => generateSerialNumber());
  expect(generatedTokens.every((token) => /^[0-9a-f]{32}$/.test(token))).toBe(
    true,
  );
  expect(serials.every((serial) => /^HV-[a-f0-9-]{36}$/.test(serial))).toBe(
    true,
  );
  expect(new Set(generatedTokens).size).toBe(1000);
  expect(new Set(serials).size).toBe(1000);
});

it.each([1, 100, 1000])(
  'issues exactly %i unique authentication records',
  async (quantity) => {
    const batch = await createBatch(quantity);
    const {
      body: { data },
    } = await generate(batch._id, quantity).expect(201);
    expect(data).toEqual({
      batchId: batch._id,
      batchNumber: batch.batchNumber,
      requestedQuantity: quantity,
      generatedQuantity: quantity,
      totalGeneratedQuantity: quantity,
      remainingQuantity: 0,
      batchStatus: 'GENERATED',
    });
    const units = await ProductUnit.find({ batchId: batch._id })
      .sort('unitNumber')
      .lean();
    expect(units).toHaveLength(quantity);
    expect(new Set(units.map((unit) => unit.uniqueToken)).size).toBe(quantity);
    expect(new Set(units.map((unit) => unit.serialNumber)).size).toBe(quantity);
    for (const [index, unit] of units.entries()) {
      expect(unit.unitNumber).toBe(index + 1);
      expect(unit.productId.toString()).toBe(batch.productId);
      expect(unit.verificationURL).toBe(
        'https://old.example.com/store/verify/' + unit.uniqueToken,
      );
      expect(unit.status).toBe('GENERATED');
      expect(unit.scanCount).toBe(0);
    }
  },
);

it('enforces the three unit uniqueness constraints in MongoDB', async () => {
  const batch = await createBatch(2);
  await generate(batch._id, 1).expect(201);
  const original = await ProductUnit.findOne({ batchId: batch._id }).lean();
  delete original._id;
  const alternatives = {
    uniqueToken: tokens.generateToken(),
    serialNumber: generateSerialNumber(),
    unitNumber: 2,
  };
  for (const collision of ['uniqueToken', 'serialNumber', 'unitNumber']) {
    await expect(
      ProductUnit.collection.insertOne({
        ...original,
        ...alternatives,
        [collision]: original[collision],
      }),
    ).rejects.toMatchObject({ code: 11000 });
  }
  expect(await ProductUnit.countDocuments({ batchId: batch._id })).toBe(1);
});

it('creates the declared indexes before administrative writes succeed', async () => {
  const batch = await createBatch(1);
  await generate(batch._id, 1).expect(201);
  for (const model of [Product, Batch, ProductUnit, GenerationRequest]) {
    const indexes = await model.collection.indexes();
    for (const [key, options] of model.schema.indexes()) {
      expect(indexes).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            key,
            ...(options.unique ? { unique: true } : {}),
          }),
        ]),
      );
    }
  }
});

it('retries a real token collision while keeping existing tokens intact', async () => {
  const oldBatch = await createBatch(1);
  await generate(oldBatch._id, 1).expect(201);
  const original = await ProductUnit.findOne({ batchId: oldBatch._id }).lean();
  const newBatch = await createBatch(1);
  const collision = vi
    .spyOn(tokens, 'generateToken')
    .mockReturnValueOnce(original.uniqueToken);
  try {
    await generate(newBatch._id, 1).expect(201);
    expect(collision).toHaveBeenCalledTimes(2);
  } finally {
    collision.mockRestore();
  }
  expect(await ProductUnit.countDocuments({ batchId: newBatch._id })).toBe(1);
  expect((await ProductUnit.findById(original._id).lean()).uniqueToken).toBe(
    original.uniqueToken,
  );
});

it('supports partial issuance and rejects requests exceeding capacity or status', async () => {
  const batch = await createBatch(1000);
  const first = await generate(batch._id, 400).expect(201);
  expect(first.body.data).toMatchObject({
    remainingQuantity: 600,
    batchStatus: 'PARTIALLY_GENERATED',
  });
  await generate(batch._id, 601).expect(409);
  const final = await generate(batch._id, 600).expect(201);
  expect(final.body.data).toMatchObject({
    totalGeneratedQuantity: 1000,
    batchStatus: 'GENERATED',
  });
  await generate(batch._id, 1).expect(409);
  const numbers = await ProductUnit.find({ batchId: batch._id })
    .sort('unitNumber')
    .distinct('unitNumber');
  expect(numbers.sort((left, right) => left - right)).toEqual(
    Array.from({ length: 1000 }, (_, index) => index + 1),
  );
});

it('enforces configuration, validates request data, and declines inactive products', async () => {
  const batch = await createBatch(1500);
  await generate(batch._id, 1001).expect(400);
  await generate(batch._id, 2.5).expect(400);
  await api
    .post(path + '/generate')
    .send({ batchId: batch._id, quantity: 1 })
    .expect(400);
  await generate(batch._id, 1, 'invalid key').expect(400);
  await api
    .post(path + '/generate')
    .set('Idempotency-Key', 'extra-field')
    .send({ batchId: batch._id, quantity: 1, productId: batch.productId })
    .expect(400);
  await generate('000000000000000000000000', 1).expect(404);
  await api
    .patch(admin + '/products/' + batch.productId + '/deactivate')
    .expect(200);
  await generate(batch._id, 1).expect(409);
  expect((await Batch.findById(batch._id)).generatedQuantity).toBe(0);
});

it('uses atomic capacity guards under competing requests', async () => {
  const batch = await createBatch(10);
  const results = await Promise.all([
    generate(batch._id, 6),
    generate(batch._id, 6),
  ]);
  expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
  expect(await ProductUnit.countDocuments({ batchId: batch._id })).toBe(6);
  expect((await Batch.findById(batch._id)).generatedQuantity).toBe(6);
  expect(await GenerationRequest.countDocuments({ batchId: batch._id })).toBe(
    1,
  );
});

it('rolls back the reservation and inserted units when MongoDB rejects the idempotency write', async () => {
  const batch = await createBatch(10);
  await generate(batch._id, 1).expect(201);
  const db = mongoose.connection.db;
  const collMod = { collMod: GenerationRequest.collection.name };
  await db.command({
    ...collMod,
    validator: { mustNotExistInRequest: { $exists: true } },
    validationLevel: 'strict',
    validationAction: 'error',
  });
  const key = randomUUID();
  try {
    await generate(batch._id, 2, key).expect(500);
    expect((await Batch.findById(batch._id)).generatedQuantity).toBe(1);
    expect(await ProductUnit.countDocuments({ batchId: batch._id })).toBe(1);
    expect(await GenerationRequest.exists({ idempotencyKey: key })).toBeNull();
  } finally {
    await db.command({ ...collMod, validator: {} });
  }
  await generate(batch._id, 2, key).expect(201);
});

it('returns the original generation result for retries and rejects payload changes', async () => {
  const batch = await createBatch(6);
  const key = randomUUID();
  const first = await generate(batch._id, 3, key).expect(201);
  await generate(batch._id, 3).expect(201);
  const reducedLimit = request(
    createAdminTestApp(adminTestConfig({ MAX_QR_GENERATION_QUANTITY: 1 })),
  );
  const retry = await generate(
    batch._id.toUpperCase(),
    3,
    key,
    reducedLimit,
  ).expect(200);
  expect(retry.body).toEqual(first.body);
  const conflict = await generate(batch._id, 2, key).expect(409);
  expect(conflict.body.code).toBe('IDEMPOTENCY_CONFLICT');
  expect(await ProductUnit.countDocuments({ batchId: batch._id })).toBe(6);
});

it('deduplicates simultaneous identical requests and conflicts across batches', async () => {
  const batch = await createBatch(4);
  const key = randomUUID();
  const results = await Promise.all([
    generate(batch._id, 4, key),
    generate(batch._id, 4, key),
  ]);
  expect(results.map((result) => result.status).sort()).toEqual([200, 201]);
  expect(results[0].body).toEqual(results[1].body);
  expect(await ProductUnit.countDocuments({ batchId: batch._id })).toBe(4);
  const left = await createBatch(5);
  const right = await createBatch(5);
  const reused = randomUUID();
  const competing = await Promise.all([
    generate(left._id, 3, reused),
    generate(right._id, 3, reused),
  ]);
  expect(competing.map((result) => result.status).sort()).toEqual([201, 409]);
  expect(
    await ProductUnit.countDocuments({
      batchId: { $in: [left._id, right._id] },
    }),
  ).toBe(3);
});

it('downloads PNG and SVG from the original stored URL without persisting images or changing records', async () => {
  const batch = await createBatch(2);
  await generate(batch._id, 1).expect(201);
  const original = await ProductUnit.findOne({ batchId: batch._id }).lean();
  const before = await readdir(process.cwd());
  const changedApp = request(
    createAdminTestApp(
      adminTestConfig({ VERIFICATION_BASE_URL: 'https://new.example.com' }),
    ),
  );
  const idPath = path + '/' + original._id;
  const png = await api
    .get(idPath + '/png')
    .expect(200)
    .expect('Content-Type', /image\/png/);
  const repeated = await changedApp
    .get(idPath + '/png')
    .expect(200)
    .expect('Cache-Control', 'private, no-store');
  expect(png.headers['content-disposition'].replaceAll('"', '')).toBe(
    'attachment; filename=' + original.serialNumber + '.png',
  );
  expect(decodePNG(png.body)).toBe(original.verificationURL);
  expect(repeated.body).toEqual(png.body);
  const svg = await changedApp
    .get(idPath + '/svg')
    .buffer(true)
    .parse((response, done) => {
      response.setEncoding('utf8');
      let text = '';
      response.on('data', (chunk) => {
        text += chunk;
      });
      response.on('end', () => done(null, text));
      response.on('error', done);
    })
    .expect(200)
    .expect('Content-Type', /image\/svg\+xml/);
  expect(svg.body).toMatch(/^<svg[\s\S]*<path/);
  expect(svg.headers['content-disposition'].replaceAll('"', '')).toBe(
    'attachment; filename=' + original.serialNumber + '.svg',
  );
  const dataUrl = await generateQRDataURL(original.verificationURL);
  expect(decodePNG(Buffer.from(dataUrl.split(',')[1], 'base64'))).toBe(
    original.verificationURL,
  );
  expect(await ProductUnit.findById(original._id).lean()).toEqual(original);
  expect(await ProductUnit.countDocuments({ batchId: batch._id })).toBe(1);
  expect(await readdir(process.cwd())).toEqual(before);
  await generate(batch._id, 1, randomUUID(), changedApp).expect(201);
  const issuedLater = await ProductUnit.findOne({
    batchId: batch._id,
    unitNumber: 2,
  }).lean();
  expect(issuedLater.verificationURL).toBe(
    'https://new.example.com/verify/' + issuedLater.uniqueToken,
  );
});

it('retrieves paginated records and preserves immutable unit fields', async () => {
  const batch = await createBatch(3);
  await generate(batch._id, 3).expect(201);
  const listing = await api
    .get(path + '/batch/' + batch._id)
    .query({ page: 2, limit: 1 })
    .expect(200);
  const unit = listing.body.data.items[0];
  expect(unit.unitNumber).toBe(2);
  await api.get(path + '/' + unit._id).expect(200);
  const serialLookup = await api
    .get(path + '/serial/' + unit.serialNumber)
    .expect(200);
  expect(serialLookup.body.data._id).toBe(unit._id);
  await api
    .get(path)
    .query({ productId: batch.productId, status: 'GENERATED' })
    .expect(200);
  await api.get(path + '/not-an-id').expect(400);
  await api.get(path + '/000000000000000000000000/png').expect(404);
  const stored = await ProductUnit.findById(unit._id);
  Object.assign(stored, {
    productId: new mongoose.Types.ObjectId(),
    batchId: new mongoose.Types.ObjectId(),
    unitNumber: 9,
    serialNumber: generateSerialNumber(),
    uniqueToken: tokens.generateToken(),
    verificationURL: 'https://new.example.com/verify/changed',
  });
  await stored.save();
  const unchanged = await api.get(path + '/' + unit._id).expect(200);
  for (const field of [
    'productId',
    'batchId',
    'unitNumber',
    'serialNumber',
    'uniqueToken',
    'verificationURL',
  ]) {
    expect(unchanged.body.data[field]).toBe(unit[field]);
  }
});

it('keeps admin endpoints inaccessible to unauthenticated requests', async () => {
  const publicApi = request(createApp(adminTestConfig()));
  await publicApi.get('/api/v1/health').expect(200);
  await publicApi.get('/api/v1/ready').expect(200);
  await publicApi.get(admin + '/products').expect(401);
  await publicApi
    .post(admin + '/batches')
    .send({})
    .expect(401);
  await publicApi.get(path).expect(401);
  await publicApi
    .post(path + '/generate')
    .send({})
    .expect(401);
});

it.each([
  'https://localhost:5173',
  'https://127.0.0.1',
  'https://host.local',
  'https://example.com',
  'http://verify.brand-name.com',
])('rejects production verification base %s', (base) => {
  expect(() =>
    adminTestConfig({ NODE_ENV: 'production', VERIFICATION_BASE_URL: base }),
  ).toThrow('VERIFICATION_BASE_URL');
});
