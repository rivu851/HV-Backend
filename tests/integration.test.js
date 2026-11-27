import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import jsQR from 'jsqr';
import mongoose from 'mongoose';
import { PNG } from 'pngjs';
import { expect, it } from 'vitest';
import Product from '../models/Product.js';
import ProductQRCode from '../models/ProductQRCode.js';
import ScanHistory from '../models/ScanHistory.js';
import { useReplicaSet } from './adminTestApp.js';
import {
  adminRoot,
  apiRoot,
  bearer,
  categoryAs,
  collectBuffer,
  loginAs,
  masterApp,
  productAs,
  testAdmin,
} from './masterTestApp.js';

useReplicaSet('hv_master_integration', false);

const execute = promisify(execFile);

async function verifyFromNewProcess(config, authorization, qrCode) {
  const uri = new URL(config.MONGODB_URI);
  uri.pathname = '/hv_master_integration';
  const source = `
    import { once } from 'node:events';
    import { createServer } from 'node:net';
    const probe = createServer().listen(0, '127.0.0.1');
    await once(probe, 'listening');
    process.env.PORT = String(probe.address().port);
    probe.close();
    await once(probe, 'close');
    await import('./server.js');
    try {
      const url = 'http://127.0.0.1:' + process.env.PORT + process.env.TEST_QR_PATH;
      const response = await fetch(url, {
        headers: { Authorization: process.env.TEST_AUTHORIZATION },
        signal: AbortSignal.timeout(3000),
      });
      const { data } = await response.json();
      if (!response.ok || data?.id !== process.env.TEST_QR_ID ||
          data.verificationURL !== process.env.TEST_QR_URL) {
        throw new Error('The fresh server did not return the original QR identity');
      }
    } finally {
      process.emit('SIGTERM');
    }
  `;
  await execute(process.execPath, ['--input-type=module', '--eval', source], {
    env: {
      ...process.env,
      NODE_ENV: 'test',
      MONGODB_URI: uri.href,
      JWT_SECRET: config.JWT_SECRET,
      JWT_ISSUER: config.JWT_ISSUER,
      JWT_AUDIENCE: config.JWT_AUDIENCE,
      VERIFICATION_BASE_URL: 'https://new.example.com',
      TEST_QR_PATH: qrCode.previewEndpoint.replace('/preview', ''),
      TEST_AUTHORIZATION: authorization,
      TEST_QR_ID: qrCode.id,
      TEST_QR_URL: qrCode.verificationURL,
    },
    timeout: 12000,
    windowsHide: true,
  });
}

it('authenticates, issues, prints, repeatedly verifies, edits, disables, enables and reports the same QR', async () => {
  const { api, config } = masterApp();
  const user = await testAdmin(config);
  const token = await loginAs(api, user);
  const auth = bearer(token);
  const category = await categoryAs(api, token, { name: 'Creatine' });
  const { product, qrCode } = await productAs(api, token, category._id, {
    sku: 'HV-CR-100-LEMON',
    description: 'Original label',
    price: 599,
  });
  const path = adminRoot + '/products/' + product.id;
  const qrPath = path + '/qr';
  expect(qrCode.verificationURL).toBe(
    config.VERIFICATION_BASE_URL + '/verify/product/' + qrCode.uniqueToken,
  );
  const repeat = await api
    .post(qrPath + '/generate')
    .set('Authorization', auth)
    .expect(200);
  expect(repeat.body.data).toEqual(qrCode);
  const preview = await api
    .get(qrCode.previewEndpoint)
    .set('Authorization', auth)
    .expect(200)
    .expect('Content-Type', /image\/png/);
  expect(preview.headers['content-disposition']).toMatch(/^inline/);
  const png = await api
    .get(qrCode.pngDownloadEndpoint)
    .set('Authorization', auth)
    .expect(200)
    .expect('Content-Type', /image\/png/);
  expect(png.headers['content-disposition']).toContain(
    qrCode.serialNumber + '.png',
  );
  expect(png.body).toEqual(preview.body);
  const decoded = PNG.sync.read(png.body);
  expect(
    jsQR(new Uint8ClampedArray(decoded.data), decoded.width, decoded.height)
      .data,
  ).toBe(qrCode.verificationURL);
  const svg = await api
    .get(qrCode.svgDownloadEndpoint)
    .set('Authorization', auth)
    .buffer(true)
    .parse(collectBuffer)
    .expect(200)
    .expect('Content-Type', /image\/svg\+xml/);
  expect(svg.body.toString()).toMatch(/^<svg/);
  expect(svg.headers['content-disposition']).toContain(
    qrCode.serialNumber + '.svg',
  );
  const pdf = await api
    .get(qrCode.pdfDownloadEndpoint)
    .query({ copies: 24 })
    .set('Authorization', auth)
    .buffer(true)
    .parse(collectBuffer)
    .expect(200)
    .expect('Content-Type', /application\/pdf/);
  expect(pdf.body.toString('latin1').match(/\/Type\s*\/Page\b/g)).toHaveLength(
    2,
  );
  expect(await ProductQRCode.countDocuments({ productId: product.id })).toBe(1);
  const publicPath = apiRoot + '/verify/product/' + qrCode.uniqueToken;
  await api.get(publicPath).expect(200);
  expect((await ProductQRCode.findById(qrCode.id)).scanCount).toBe(0);
  for (let scan = 0; scan < 100; scan += 1) {
    await api
      .post(publicPath + '/scan')
      .set('User-Agent', 'Test customer ' + (scan % 4))
      .send({ eventId: randomUUID() })
      .expect(201);
  }
  await api
    .patch(path)
    .set('Authorization', auth)
    .send({ description: 'Updated label', price: 649 })
    .expect(200);
  const verified = await api.get(publicPath).expect(200);
  expect(verified.body.data).toMatchObject({
    verificationStatus: 'REGISTERED_PRODUCT',
    product: { description: 'Updated label', price: 649 },
  });
  await api
    .patch(path)
    .set('Authorization', auth)
    .send({ flavour: 'Orange' })
    .expect(409);
  await api
    .patch(qrPath + '/disable')
    .set('Authorization', auth)
    .expect(200);
  expect(
    (await api.get(publicPath).expect(200)).body.data.verificationStatus,
  ).toBe('QR_DISABLED');
  await api
    .post(publicPath + '/scan')
    .send({})
    .expect(409);
  await api
    .patch(qrPath + '/enable')
    .set('Authorization', auth)
    .expect(200);
  const current = (await api.get(qrPath).set('Authorization', auth).expect(200))
    .body.data;
  expect(current).toMatchObject({
    uniqueToken: qrCode.uniqueToken,
    verificationURL: qrCode.verificationURL,
    scanCount: 100,
  });
  expect(
    (await api.get(publicPath).expect(200)).body.data.verificationStatus,
  ).toBe('REGISTERED_PRODUCT');
  const overview = (
    await api
      .get(adminRoot + '/analytics/overview')
      .set('Authorization', auth)
      .expect(200)
  ).body.data;
  expect(overview).toMatchObject({
    totalCategories: 1,
    totalProducts: 1,
    activeProducts: 1,
    totalQRs: 1,
    activeQRs: 1,
    totalScans: 100,
    mostScannedProducts: [{ productId: product.id, scans: 100 }],
  });
  const productAnalytics = (
    await api
      .get(adminRoot + '/analytics/products/' + product.id)
      .set('Authorization', auth)
      .expect(200)
  ).body.data;
  expect(productAnalytics.totalScans).toBe(100);
  expect(productAnalytics.firstScannedAt).toBeTruthy();
  const scans = (
    await api
      .get(adminRoot + '/analytics/scans')
      .set('Authorization', auth)
      .query({ page: 2, limit: 3, productId: product.id })
      .expect(200)
  ).body.data;
  expect(scans.items).toHaveLength(3);
  expect(scans.pagination.total).toBe(100);
  expect(scans.items[0]).not.toHaveProperty('userAgent');
  const filtered = (
    await api
      .get(adminRoot + '/analytics/scans')
      .set('Authorization', auth)
      .query({ to: '2000-01-01' })
      .expect(200)
  ).body.data;
  expect(filtered.pagination.total).toBe(0);
  expect(await ScanHistory.countDocuments({ productId: product.id })).toBe(100);
  await api.get(qrCode.pngDownloadEndpoint).expect(401);
  await api.patch(qrPath + '/disable').expect(401);
});

it('issues one identity under concurrency, preserves it across app restart and rolls back failed automatic issuance', async () => {
  const { api, config } = masterApp();
  const token = await loginAs(api, await testAdmin(config));
  const auth = bearer(token);
  const category = await categoryAs(api, token);
  const a = await productAs(api, token, category._id);
  const b = await productAs(api, token, category._id, { weight: 300 });
  expect(a.qrCode.uniqueToken).not.toBe(b.qrCode.uniqueToken);
  const legacy = await Product.create({
    name: 'Legacy variant',
    sku: 'LEGACY-' + randomUUID(),
    category: category.name,
    weight: 1,
    weightUnit: 'kg',
  });
  const legacyPath = adminRoot + '/products/' + legacy._id + '/qr';
  const results = await Promise.all(
    Array.from({ length: 6 }, () =>
      api.post(legacyPath + '/generate').set('Authorization', auth),
    ),
  );
  expect(results.map(({ status }) => status).sort()).toEqual([
    200, 200, 200, 200, 200, 201,
  ]);
  expect(new Set(results.map(({ body }) => body.data.uniqueToken)).size).toBe(
    1,
  );
  const { api: restarted } = masterApp({
    VERIFICATION_BASE_URL: 'https://new.example.com',
  });
  await verifyFromNewProcess(config, auth, a.qrCode);
  const persisted = (
    await restarted
      .get(a.qrCode.previewEndpoint.replace('/preview', ''))
      .set('Authorization', auth)
      .expect(200)
  ).body.data;
  expect(persisted).toEqual(a.qrCode);
  expect(await ProductQRCode.countDocuments({ productId: legacy._id })).toBe(1);
  const list = await restarted
    .get(adminRoot + '/products')
    .set('Authorization', auth)
    .query({ categoryId: category._id, weight: 300, sort: 'weight' })
    .expect(200);
  expect(list.body.data.items).toHaveLength(1);
  expect(list.body.data.items[0]._id).toBe(b.product.id);
  const db = mongoose.connection.db;
  await db.command({
    collMod: ProductQRCode.collection.name,
    validator: { invalid: { $exists: true } },
  });
  try {
    const sku = 'ROLLBACK-' + randomUUID();
    await restarted
      .post(adminRoot + '/products')
      .set('Authorization', auth)
      .send({
        name: 'Rollback',
        sku,
        categoryId: category._id,
        weight: 1,
        weightUnit: 'kg',
      })
      .expect(500);
    expect(await Product.exists({ sku })).toBeNull();
  } finally {
    await db.command({ collMod: ProductQRCode.collection.name, validator: {} });
  }
  for (const model of [Product, ProductQRCode, ScanHistory]) {
    const actual = await model.collection.indexes();
    for (const [key, options] of model.schema.indexes()) {
      expect(actual).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            key,
            ...(options.unique && { unique: true }),
          }),
        ]),
      );
    }
  }
});
