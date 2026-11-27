import mongoose from 'mongoose';

export const batchStatuses = [
  'CREATED',
  'PARTIALLY_GENERATED',
  'GENERATED',
  'ACTIVE',
  'REVOKED',
];
export const generatableStatuses = batchStatuses.slice(0, 2);
const { ObjectId } = mongoose.Schema.Types;

const schema = new mongoose.Schema(
  {
    productId: {
      type: ObjectId,
      ref: 'Product',
      required: true,
      immutable: true,
    },
    batchNumber: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
      immutable: true,
    },
    manufacturingDate: { type: Date, required: true, immutable: true },
    expiryDate: {
      type: Date,
      required: true,
      immutable: true,
      validate(value) {
        return value > this.manufacturingDate;
      },
    },
    quantity: {
      type: Number,
      min: 1,
      required: true,
      validate: Number.isSafeInteger,
      immutable: true,
    },
    generatedQuantity: {
      type: Number,
      min: 0,
      required: true,
      default: 0,
      validate(value) {
        return Number.isSafeInteger(value) && value <= this.quantity;
      },
    },
    status: {
      type: String,
      enum: batchStatuses,
      required: true,
      default: 'CREATED',
    },
  },
  { timestamps: true },
);

schema.index({ productId: 1, batchNumber: 1 }, { unique: true });
schema.index({ batchNumber: 1 });
schema.index({ status: 1, _id: -1 });

export default mongoose.model('Batch', schema);
