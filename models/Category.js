import mongoose from 'mongoose';

const schema = new mongoose.Schema(
  {
    name: { type: String, trim: true, required: true, maxlength: 120 },
    normalizedName: { type: String, required: true, select: false },
    slug: {
      type: String,
      required: true,
      maxlength: 120,
      match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    },
    description: { type: String, trim: true, maxlength: 2000 },
    status: { type: String, enum: ['ACTIVE', 'INACTIVE'], default: 'ACTIVE' },
  },
  { timestamps: true },
);
schema.index({ normalizedName: 1 }, { unique: true });
schema.index({ slug: 1 }, { unique: true });
schema.index({ status: 1, _id: -1 });
export default mongoose.model('Category', schema);
