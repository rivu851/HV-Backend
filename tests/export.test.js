import { readdir } from 'node:fs/promises';
import { expect, it } from 'vitest';
import ProductQRCode from '../models/ProductQRCode.js';
import { useReplicaSet } from './adminTestApp.js';
import {
  adminRoot,
  bearer,
  categoryAs,
  collectBuffer,
  loginAs,
  masterApp,
  productAs,
  testAdmin,
} from './masterTestApp.js';

useReplicaSet('hv_exports', false);
const pages = (pdf) =>
  [...pdf.toString('latin1').matchAll(/\/Type\s*\/Page\b/g)].length;

it('exports single and mixed PDFs with exact printable copy counts and bounded layout', async () => {
  const { api, config } = masterApp({ MAX_PDF_LABEL_COPIES: 6 });
  const token = await loginAs(api, await testAdmin(config));
  const auth = bearer(token);
  const category = await categoryAs(api, token);
  const a = await productAs(api, token, category._id);
  const b = await productAs(api, token, category._id, { weight: 300 });
  const path = adminRoot + '/products/' + a.product.id + '/qr/pdf';
  const bulk = adminRoot + '/qr/export/pdf';
  const dimensions = { widthMm: 190, heightMm: 260 };
  const before = await readdir(process.cwd());
  const single = await api
    .get(path)
    .set('Authorization', auth)
    .query({ copies: 3, ...dimensions })
    .buffer(true)
    .parse(collectBuffer)
    .expect(200)
    .expect('Content-Type', /application\/pdf/);
  expect(single.body.subarray(0, 5).toString()).toBe('%PDF-');
  expect(pages(single.body)).toBe(3);
  expect(single.headers['content-disposition']).toContain(
    a.qrCode.serialNumber + '.pdf',
  );
  expect(single.headers['cache-control']).toBe('private, no-store');
  const products = [
    { productId: a.product.id, copies: 2 },
    { productId: b.product.id, copies: 3 },
  ];
  const mixed = await api
    .post(bulk)
    .set('Authorization', auth)
    .send({ products, ...dimensions })
    .buffer(true)
    .parse(collectBuffer)
    .expect(200)
    .expect('Content-Type', /application\/pdf/);
  expect(pages(mixed.body)).toBe(5);
  expect(mixed.headers['content-disposition']).toContain(
    'HV-Nutrition-QR-labels.pdf',
  );
  await api
    .get(path)
    .set('Authorization', auth)
    .query({ copies: 7 })
    .expect(400);
  await api
    .get(path)
    .set('Authorization', auth)
    .query({ widthMm: 10 })
    .expect(400);
  await api
    .post(bulk)
    .set('Authorization', auth)
    .send({ products: [products[0], products[0]] })
    .expect(400);
  await api
    .post(bulk)
    .set('Authorization', auth)
    .send({ products: [{ productId: '0'.repeat(24), copies: 1 }] })
    .expect(404);
  await api.get(path).expect(401);
  expect(await ProductQRCode.countDocuments()).toBe(2);
  expect(await ProductQRCode.countDocuments({ scanCount: 0 })).toBe(2);
  expect(await readdir(process.cwd())).toEqual(before);
});
