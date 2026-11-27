import mongoose from 'mongoose';

export const productStatuses = ['ACTIVE', 'INACTIVE'];
export const identityFields = [
  'name',
  'sku',
  'category',
  'categoryId',
  'brand',
  'weight',
  'weightUnit',
  'flavour',
];

const schema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    sku: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      match: /^[A-Z0-9][A-Z0-9_-]{0,63}$/,
    },
    category: { type: String, required: true, trim: true, maxlength: 120 },
    categoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Category' },
    brand: {
      type: String,
      trim: true,
      maxlength: 120,
      default: 'HV Nutrition',
    },
    weight: {
      type: Number,
      required: true,
      validate: (value) => Number.isFinite(value) && value > 0,
    },
    weightUnit: { type: String, required: true, enum: ['g', 'kg'] },
    flavour: { type: String, trim: true, maxlength: 80 },
    price: { type: Number, min: 0, validate: Number.isFinite },
    description: { type: String, trim: true, maxlength: 2000 },
    shortDescription: { type: String, trim: true, maxlength: 300 },
    ingredients: [String],
    benefits: [String],
    usageInstructions: { type: String, trim: true, maxlength: 2000 },
    warnings: [String],
    nutritionFacts: [
      new mongoose.Schema(
        {
          name: { type: String, required: true, maxlength: 100 },
          amount: {
            type: Number,
            min: 0,
            required: true,
            validate: Number.isFinite,
          },
          unit: { type: String, maxlength: 32, required: true },
        },
        { _id: false },
      ),
    ],
    servingsPerContainer: {
      type: Number,
      min: Number.MIN_VALUE,
      validate: Number.isFinite,
    },
    servingSize: { type: String, trim: true, maxlength: 100 },
    imageUrls: [String],
    status: {
      type: String,
      enum: productStatuses,
      default: 'ACTIVE',
      required: true,
    },
    hasIssuedUnits: { type: Boolean, default: false, select: false },
    hasProductQR: { type: Boolean, default: false, select: false },
  },
  { timestamps: true },
);

schema.index({ sku: 1 }, { unique: true });
schema.index({ category: 1, flavour: 1 });
schema.index({ categoryId: 1, _id: -1 });
schema.index({ weight: 1, _id: -1 });
schema.index({ flavour: 1 });
schema.index({ status: 1, _id: -1 });

export default mongoose.model('Product', schema);
