import { models } from "../db/index.js";
import { fail, isObjectId, str } from "./input.js";
import { IMAGE_TYPES } from "../db/models/Media.js";

const { Media, Product } = models;

// The request body must arrive as raw image bytes (Content-Type: image/…), so
// no multipart parsing or extra dependency is needed. express.raw populates
// req.body only for allowed image types; anything else reaches checkUpload
// without one and is rejected with 415.
export function checkUpload(req, _res, next) {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw fail(415, "Upload a JPEG, PNG, WebP, GIF or AVIF image.");
  next();
}

// CREATE — store the image bytes in MongoDB and hand back the URL products use.
export async function uploadMedia(req, res) {
  const mimeType = String(req.headers["content-type"]).split(";")[0].trim().toLowerCase();
  const media = await Media.create({
    filename: str(req.query.filename, 255),
    mimeType,
    size: req.body.length,
    data: req.body,
    uploadedBy: req.user?._id ?? null,
  });
  res.status(201).json({ id: String(media._id), url: `/media/${media._id}`, mimeType, size: media.size });
}

// READ — serve the stored bytes for <img> tags on the storefront and in admin.
export async function getMedia(req, res) {
  if (!isObjectId(req.params.id)) throw fail(404, "Image not found.");
  const media = await Media.findById(req.params.id).lean();
  if (!media) throw fail(404, "Image not found.");
  res.set("Cache-Control", "public, max-age=86400"); // one day; max-age takes seconds only
  res.type(media.mimeType).send(media.data.buffer);
}

// DELETE — called for uploaded images a product no longer references, so old
// uploads do not pile up in the database forever.
export async function deleteUnreferenced(ids) {
  for (const id of ids) {
    if (!isObjectId(id)) continue;
    const used = await Product.exists({ "images.url": `/media/${id}` });
    if (!used) await Media.deleteOne({ _id: id }).catch(() => {});
  }
}
