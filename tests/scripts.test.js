import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import Batch from '../models/Batch.js';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import ProductQRCode from '../models/ProductQRCode.js';
import ProductUnit from '../models/ProductUnit.js';
import User from '../models/User.js';
import { generateSerialNumber } from '../utils/generateSerialNumber.js';
import { generateToken } from '../utils/generateToken.js';
import { useReplicaSet } from './adminTestApp.js';
import { loginAs, masterApp, password } from './masterTestApp.js';

const database = 'hv_script_tests';
useReplicaSet(database, false);
const execute = promisify(execFile);

function runScript(script, config, args = [], settings = {}) {
  const uri = new URL(config.MONGODB_URI);
  uri.pathname = '/' + database;
  return execute(process.execPath, ['scripts/' + script, ...args], {
    env: {
      ...process.env,
      NODE_ENV: 'test',
      MONGODB_URI: uri.href,
      JWT_SECRET: config.JWT_SECRET,
      BCRYPT_SALT_ROUNDS: '10',
      VERIFICATION_BASE_URL: config.VERIFICATION_BASE_URL,
      ...settings,
    },
    timeout: 15000,
    windowsHide: true,
  });
}

it('creates a hashed SUPER_ADMIN once and accepts that administrator at login', async () => {
  const { api, config } = masterApp();
  const email = randomUUID() + '@example.com';
  const fields = {
    ADMIN_NAME: 'Seeded administrator',
    ADMIN_EMAIL: email,
    ADMIN_PASSWORD: password,
  };
  await runScript('seedAdmin.js', config, [], fields);
  const first = await User.findOne({ email }).select('+password');
  expect(first.role).toBe('SUPER_ADMIN');
  expect(first.password).toMatch(/^\$2/);
  expect(first.password).not.toBe(password);
  const repeated = await runScript('seedAdmin.js', config, [], {
    ...fields,
    ADMIN_PASSWORD: 'Another isolated test password',
  });
  expect(repeated.stdout).toContain('already exists');
  expect((await User.findById(first._id).select('+password')).password).toBe(
    first.password,
  );
  await loginAs(api, first);
});

it('dry runs and migrates legacy products idempotently without changing issued unit identity', async () => {
  const { config } = masterApp();
  const product = await Product.create({
    name: 'Legacy variant',
    sku: 'LEGACY-MIGRATION',
    category: 'Legacy Aminos',
    weight: 100,
    weightUnit: 'g',
    hasIssuedUnits: true,
  });
  const batch = await Batch.create({
    productId: product._id,
    batchNumber: 'LEGACY-BATCH',
    manufacturingDate: new Date('2026-01-01'),
    expiryDate: new Date('2028-01-01'),
    quantity: 1,
    generatedQuantity: 1,
    status: 'GENERATED',
  });
  const unitToken = generateToken();
  const unit = await ProductUnit.create({
    productId: product._id,
    batchId: batch._id,
    unitNumber: 1,
    serialNumber: generateSerialNumber(),
    uniqueToken: unitToken,
    verificationURL: 'https://old.example.com/verify/' + unitToken,
  });
  const dry = await runScript('migrateProductQR.js', config, ['--dry-run']);
  expect(dry.stdout).toContain('"eligibleForIssuance": 1');
  expect(await ProductQRCode.countDocuments()).toBe(0);
  expect(await Category.countDocuments()).toBe(0);
  const applied = await runScript('migrateProductQR.js', config, ['--apply']);
  expect(applied.stdout).toContain('"issued": 1');
  const code = await ProductQRCode.findOne({ productId: product._id }).lean();
  expect(code.verificationURL).toContain('/verify/product/');
  const linked = await Product.findById(product._id).lean();
  expect(String(linked.categoryId)).toBe(
    String((await Category.findOne({ name: 'Legacy Aminos' }))._id),
  );
  expect(linked.category).toBe(product.category);
  const repeated = await runScript(
    'migrateProductQR.js',
    { ...config, VERIFICATION_BASE_URL: 'https://new.example.com' },
    ['--apply'],
  );
  expect(repeated.stdout).toContain('"alreadyIssued": 1');
  expect(
    await ProductQRCode.findOne({ productId: product._id }).lean(),
  ).toEqual(code);
  expect((await ProductUnit.findById(unit._id)).uniqueToken).toBe(unitToken);
  expect((await ProductUnit.findById(unit._id)).verificationURL).toBe(
    unit.verificationURL,
  );
  expect(await Batch.exists({ _id: batch._id })).toBeTruthy();
});
