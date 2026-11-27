import mongoose from 'mongoose';
import { tokenPattern } from './ProductUnit.js';

const schema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
      immutable: true,
    },
    uniqueToken: {
      type: String,
      required: true,
      immutable: true,
      match: tokenPattern,
    },
    verificationURL: {
      type: String,
      required: true,
      immutable: true,
      validate(value) {
        const url = URL.parse(value);
        return (
          !!url &&
          ['http:', 'https:'].includes(url.protocol) &&
          !url.username &&
          !url.password &&
          !url.search &&
          !url.hash &&
          url.pathname.endsWith('/verify/product/' + this.uniqueToken)
        );
      },
    },
    serialNumber: {
      type: String,
      required: true,
      immutable: true,
      match: /^HV-QR-[a-f0-9-]{36}$/,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'DISABLED'],
      default: 'ACTIVE',
      required: true,
    },
    scanCount: {
      type: Number,
      min: 0,
      default: 0,
      validate: Number.isSafeInteger,
    },
    firstScannedAt: { type: Date, default: null },
    lastScannedAt: { type: Date, default: null },
    generatedAt: {
      type: Date,
      default: Date.now,
      immutable: true,
      required: true,
    },
  },
  { timestamps: true },
);
schema.index({ productId: 1 }, { unique: true });
schema.index({ uniqueToken: 1 }, { unique: true });
schema.index({ serialNumber: 1 }, { unique: true });
schema.index({ status: 1 });
schema.index({ createdAt: -1 });
schema.index({ scanCount: -1 });
export default mongoose.model('ProductQRCode', schema);
