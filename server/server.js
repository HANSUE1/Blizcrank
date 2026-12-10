// Serves the storefront, the admin page and the API. The browser never sees MONGODB_URI.

import express from "express";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { connect, mongoose, models } from "./db/index.js";
import { attachUser } from "./middleware/auth.js";
import { catalogRoutes } from "./routes/catalogRoutes.js";
import { productRoutes } from "./routes/productRoutes.js";
import { mediaRoutes } from "./routes/mediaRoutes.js";
import { authRoutes } from "./routes/authRoutes.js";
import { orderRoutes } from "./routes/orderRoutes.js";
import { userRoutes } from "./routes/userRoutes.js";
import { newsletterRoutes } from "./routes/newsletterRoutes.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url)); // the project folder
const PUBLIC = join(ROOT, "public");

export const app = express();
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.set("X-Content-Type-Options", "nosniff");
  if (req.path.startsWith("/api/")) res.set("Cache-Control", "no-store");
  next();
});

app.use("/api", express.json({ limit: "200kb" }), attachUser(models));

app.use("/api/catalog", catalogRoutes);
app.use("/api/products", productRoutes);
app.use("/media", mediaRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/users", userRoutes);
app.use("/api/newsletter", newsletterRoutes);

// The storefront is everything in public/ and nothing else, so server code and .env are never reachable.
// "/" is the landing page (public/index.html); the shop is public/shop.html at "/shop". The shop loads its files by
// relative path, so "/shop/" is sent to "/shop" where those paths resolve.
app.get("/shop", (req, res) => {
  if (req.path !== "/shop") return res.redirect(301, "/shop" + req.url.slice(req.path.length));
  res.sendFile(join(PUBLIC, "shop.html"));
});
app.use("/images", express.static(join(PUBLIC, "images"), { maxAge: "1d" }));
app.use(express.static(PUBLIC));
// The admin app is served to admins only; anyone else goes to the store's sign-in. Every admin API checks the role again.
app.use("/admin", attachUser(models), (req, res, next) => {
  if (req.user?.role !== "admin") return res.redirect(302, "/shop#account");
  res.set("Cache-Control", "no-store"); // never let a browser cache show it to the next person
  next();
}, express.static(join(ROOT, "admin/dist")));

app.use((req, res) => res.status(404).json({ error: "Not found" }));

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err.code === 11000) {
    if (err.keyValue?.email) return res.status(409).json({ error: "An account with that email already exists." });
    return res.status(409).json({ error: "A product with that name or SKU already exists." });
  }
  if (err.type === "entity.parse.failed" || err.type === "entity.too.large") {
    return res.status(400).json({ error: "The request body is not valid JSON or is too large." });
  }
  // Name the field, not the model internals Mongoose puts in its messages.
  if (err.name === "CastError") return res.status(400).json({ error: `"${err.path}" has an invalid value.` });
  if (err.name === "ValidationError") {
    const first = Object.values(err.errors ?? {})[0];
    return res.status(400).json({ error: first?.kind === "maxlength" ? `"${first.path}" is too long.` : `"${first?.path ?? "A field"}" is missing or invalid.` });
  }
  if (err.name === "VersionError") return res.status(409).json({ error: "This record changed while you were editing. Reload and try again." });
  if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: err.message });
  console.error("[server]", err);
  res.status(500).json({ error: "Something went wrong on the server." });
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = process.env.PORT || 3000;
  try {
    await connect();
  } catch (err) {
    console.error("[db] Connection failed:", err.message);
    process.exit(1);
  }
  console.log(`[db] Host: ${mongoose.connection.host}`);
  app.listen(port, "localhost", (err) => {
    if (err) {
      console.error("[server]", err.message);
      process.exit(1);
    }
    console.log(`[server] Store: http://localhost:${port}`);
    console.log(`[server] Admin: http://localhost:${port}/admin/`);
  });
}
