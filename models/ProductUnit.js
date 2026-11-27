import mongoose from 'mongoose';

export const unitStatuses = ['GENERATED', 'ACTIVE', 'REVOKED'];
export const tokenPattern = /^[a-f0-9]{32}$/;
export const serialPattern = /^HV-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const { ObjectId } = mongoose.Schema.Types;

const schema = new mongoose.Schema(
  {
    productId: {
      type: ObjectId,
      ref: 'Product',
      required: true,
      immutable: true,
    },
    batchId: { type: ObjectId, ref: 'Batch', required: true, immutable: true },
    unitNumber: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isSafeInteger,
      immutable: true,
    },
    serialNumber: {
      type: String,
      required: true,
      match: serialPattern,
      immutable: true,
    },
    uniqueToken: {
      type: String,
      required: true,
      match: tokenPattern,
      immutable: true,
    },
    verificationURL: {
      type: String,
      required: true,
      immutable: true,
      validate(value) {
        const url = URL.parse(value);
        return Boolean(
          url &&
          ['http:', 'https:'].includes(url.protocol) &&
          !url.username &&
          !url.password &&
          !url.search &&
          !url.hash &&
          url.pathname.endsWith('/verify/' + this.uniqueToken),
        );
      },
    },
    status: {
      type: String,
      enum: unitStatuses,
      required: true,
      default: 'GENERATED',
    },
    scanCount: {
      type: Number,
      min: 0,
      required: true,
      default: 0,
      validate: Number.isSafeInteger,
    },
    firstScannedAt: { type: Date, default: null },
    lastScannedAt: { type: Date, default: null },
    activatedAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
    revocationReason: { type: String, default: null },
  },
  { timestamps: true },
);

schema.index({ uniqueToken: 1 }, { unique: true });
schema.index({ serialNumber: 1 }, { unique: true });
schema.index({ batchId: 1, unitNumber: 1 }, { unique: true });
schema.index({ productId: 1, _id: -1 });
schema.index({ batchId: 1, status: 1, unitNumber: 1 });
schema.index({ status: 1, _id: -1 });
schema.index({ createdAt: 1 });

export default mongoose.model('ProductUnit', schema);
