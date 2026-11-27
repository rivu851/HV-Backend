import mongoose from 'mongoose';
const { ObjectId } = mongoose.Schema.Types;
const schema = new mongoose.Schema(
  {
    qrCodeId: {
      type: ObjectId,
      ref: 'ProductQRCode',
      required: true,
      immutable: true,
    },
    productId: {
      type: ObjectId,
      ref: 'Product',
      required: true,
      immutable: true,
    },
    scannedAt: { type: Date, required: true, immutable: true },
    requestId: { type: String, maxlength: 100 },
    userAgent: { type: String, maxlength: 256 },
    eventHash: { type: String, match: /^[a-f0-9]{64}$/, select: false },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
schema.index(
  { qrCodeId: 1, eventHash: 1, scannedAt: -1 },
  { partialFilterExpression: { eventHash: { $type: 'string' } } },
);
schema.index({ productId: 1, scannedAt: -1, _id: -1 });
schema.index({ scannedAt: -1, _id: -1 });
export default mongoose.model('ScanHistory', schema);
