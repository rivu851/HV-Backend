import mongoose from 'mongoose';
import { batchStatuses } from './Batch.js';

const counter = {
  type: Number,
  required: true,
  min: 0,
  validate: Number.isSafeInteger,
};
const resultSchema = new mongoose.Schema(
  {
    batchId: { type: String, required: true },
    batchNumber: { type: String, required: true },
    requestedQuantity: counter,
    generatedQuantity: counter,
    totalGeneratedQuantity: counter,
    remainingQuantity: counter,
    batchStatus: { type: String, enum: batchStatuses, required: true },
  },
  { _id: false },
);

const schema = new mongoose.Schema(
  {
    idempotencyKey: {
      type: String,
      required: true,
      immutable: true,
      match: /^[A-Za-z0-9._:-]{1,128}$/,
    },
    batchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Batch',
      required: true,
      immutable: true,
    },
    requestPayloadHash: {
      type: String,
      required: true,
      immutable: true,
      match: /^[a-f0-9]{64}$/,
    },
    requestedQuantity: { ...counter, min: 1, immutable: true },
    generationResult: { type: resultSchema, required: true, immutable: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

schema.index({ idempotencyKey: 1 }, { unique: true });

export default mongoose.model('GenerationRequest', schema);
