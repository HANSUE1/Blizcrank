import mongoose from "mongoose";

// ---------------------------------------------------------------------------
// Media — an image uploaded from the admin product form, stored as raw bytes
// in MongoDB so images survive without a filesystem. Products reference a
// media document only through its URL ("/media/<id>"); nothing joins them.
// ---------------------------------------------------------------------------

const MAX_BYTES = 5 * 1024 * 1024; // matches the upload route's body limit

// Images the storefront can safely serve. SVG is excluded: served inline it
// can run scripts, and the store renders these in <img> tags on public pages.
export const IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
]);

const mediaSchema = new mongoose.Schema(
  {
    filename: { type: String, trim: true, maxlength: 255, default: "" },
    mimeType: { type: String, required: true, enum: [...IMAGE_TYPES] },
    size: { type: Number, required: true, min: 1, max: MAX_BYTES },
    data: { type: Buffer, required: true }, // the image bytes; 16MB doc limit is far above MAX_BYTES
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

export default mongoose.model("Media", mediaSchema);
