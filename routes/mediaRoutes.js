import { Router, raw } from "express";
import { attachUser, requireAdmin } from "../middleware/auth.js";
import { models } from "../db/index.js";
import { IMAGE_TYPES } from "../db/models/Media.js";
import { checkUpload, uploadMedia, getMedia } from "../controllers/mediaController.js";

// Admins upload image bytes straight from an <input type="file"> as the request
// body; shoppers and the admin UI read them back at /media/<id>.
export const mediaRoutes = Router();

// GET is public (photos are public data); uploading is admin-only.
mediaRoutes.get("/:id", getMedia);
mediaRoutes.post(
  "/",
  attachUser(models),
  requireAdmin,
  raw({ type: [...IMAGE_TYPES], limit: "5mb" }),
  checkUpload,
  uploadMedia
);

// A body over the limit must say so; everything else goes to the handler in server.js.
mediaRoutes.use((err, _req, res, next) => {
  if (err.type === "entity.too.large") {
    return res.status(413).json({ error: "Images must be 5 MB or smaller." });
  }
  next(err);
});
