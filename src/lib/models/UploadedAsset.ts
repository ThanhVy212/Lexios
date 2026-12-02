import { Schema, model, models } from "mongoose";

/**
 * Server-side record of the images this app uploaded to Cloudinary.
 *
 * The word document only stores a URL. Keeping the `public_id` next to the
 * owner lets a delete remove the asset without trusting a client-supplied id,
 * while leaving images uploaded before this record existed untouched.
 */
const UploadedAssetSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    publicId: { type: String, required: true },
    url: { type: String, required: true },
    bytes: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true, versionKey: false }
);

UploadedAssetSchema.index({ userId: 1, publicId: 1 }, { unique: true });
UploadedAssetSchema.index({ userId: 1, url: 1 });

export const UploadedAssetModel =
  models.UploadedAsset || model("UploadedAsset", UploadedAssetSchema);
