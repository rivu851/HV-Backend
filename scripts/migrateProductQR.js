import { createHash } from 'node:crypto';
import { closeDB, connectDB } from '../config/db.js';
import { loadEnv } from '../config/env.js';
import { issueExistingProductQR } from '../controllers/productQRController.js';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import ProductQRCode from '../models/ProductQRCode.js';
import { ensureIndexes } from '../utils/ensureIndexes.js';
import {
  nameKey,
  normalizeName,
  slugify,
} from '../validations/categoryValidation.js';

async function categoryFor(name) {
  const normalizedName = nameKey(name);
  const base = slugify(name).slice(0, 95).replace(/-$/, '') || 'category';
  const suffix = createHash('sha256')
    .update(normalizedName)
    .digest('hex')
    .slice(0, 20);
  for (const slug of [base, base + '-' + suffix]) {
    try {
      return await Category.findOneAndUpdate(
        { normalizedName },
        { $setOnInsert: { name, slug, normalizedName, status: 'ACTIVE' } },
        { upsert: true, returnDocument: 'after', runValidators: true },
      );
    } catch (error) {
      if (error?.code !== 11000) throw error;
      const existing = await Category.findOne({ normalizedName });
      if (existing) return existing;
    }
  }
  throw new Error('Category slug conflict requires manual review');
}

async function migrate(config, apply) {
  const report = {
    mode: apply ? 'apply' : 'dry-run',
    totalProducts: 0,
    alreadyIssued: 0,
    missingQRs: 0,
    eligibleForIssuance: 0,
    categoryLinksPending: 0,
    categoryLinksWritten: 0,
    categoryIssues: 0,
    issued: 0,
    failed: 0,
    categoryIssueExamples: [],
  };
  if (apply)
    await Promise.all([ensureIndexes(Category), ensureIndexes(Product)]);
  const cursor = Product.aggregate([
    { $project: { category: 1, categoryId: 1 } },
    {
      $lookup: {
        from: ProductQRCode.collection.name,
        localField: '_id',
        foreignField: 'productId',
        as: 'qr',
      },
    },
    {
      $lookup: {
        from: Category.collection.name,
        localField: 'categoryId',
        foreignField: '_id',
        as: 'linkedCategory',
      },
    },
    {
      $project: {
        category: 1,
        categoryId: 1,
        hasQR: { $ne: ['$qr', []] },
        hasCategory: { $ne: ['$linkedCategory', []] },
      },
    },
  ]).cursor({ batchSize: 100 });
  for await (const record of cursor) {
    report.totalProducts += 1;
    if (record.hasQR) report.alreadyIssued += 1;
    else report.missingQRs += 1;
    const name =
      typeof record.category === 'string' ? normalizeName(record.category) : '';
    if (
      !record.hasCategory &&
      (record.categoryId || !name || name.length > 120)
    ) {
      report.categoryIssues += 1;
      if (report.categoryIssueExamples.length < 20) {
        report.categoryIssueExamples.push({
          productId: String(record._id),
          reason: record.categoryId
            ? 'Category reference does not exist'
            : 'Missing or invalid legacy category name',
        });
      }
      continue;
    }
    if (!record.hasQR) report.eligibleForIssuance += 1;
    if (!record.hasCategory) report.categoryLinksPending += 1;
    if (!apply) continue;
    try {
      if (!record.hasCategory) {
        const linked = await categoryFor(name);
        const result = await Product.updateOne(
          { _id: record._id, categoryId: null, category: record.category },
          { $set: { categoryId: linked._id } },
          { timestamps: false },
        );
        report.categoryLinksWritten += result.modifiedCount;
        if (
          !result.matchedCount &&
          !(await Product.exists({ _id: record._id, categoryId: linked._id }))
        ) {
          throw new Error('Product category changed during migration');
        }
      }
      if (
        !record.hasQR &&
        (await issueExistingProductQR(record._id, config)).created
      )
        report.issued += 1;
    } catch {
      report.failed += 1;
      console.error('Migration could not finish for product ' + record._id);
    }
  }
  console.info(JSON.stringify(report, null, 2));
  if (report.failed) process.exitCode = 1;
}

try {
  const args = process.argv.slice(2);
  const mode = args[0] ?? '--dry-run';
  if (args.length > 1 || !['--dry-run', '--apply'].includes(mode)) {
    throw new Error('Usage: npm run migrate:product-qr -- [--dry-run|--apply]');
  }
  const config = loadEnv();
  const apply = mode === '--apply';
  await connectDB(config.MONGODB_URI, { autoIndex: apply, autoCreate: apply });
  await migrate(config, apply);
} catch (error) {
  console.error(
    error.message?.startsWith('Usage:')
      ? error.message
      : 'Migration failed. Check configuration and MongoDB connectivity.',
  );
  process.exitCode = 1;
} finally {
  await closeDB();
}
