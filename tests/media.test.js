import test from "node:test";
import assert from "node:assert/strict";
import { app } from "../server/server.js";
import { mongoose } from "../server/db/index.js";
import { models } from "../server/db/index.js";
import { hashPassword } from "../server/db/password.js";
import { productFields } from "../server/controllers/productController.js";

// Route tests need a MongoDB; the input checks must pass without one.
const db = await mongoose.connect(
  process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/blitzcrank_test",
  { serverSelectionTimeoutMS: 2000 }
).then(() => true, () => false);

// A 1x1 PNG: the smallest image that is still a real image.
const PIXEL = Buffer.from(
  "89504e470d0a1a0a0000000d4948445200000001000000010806000000"
  + "1f15c4890000000d49444154789c626001000000ffff03000006000557bfabd40000000049454e44ae426082",
  "hex"
);

test("image form data is normalised without a database", () => {
  const form = { name: "Deck", variants: [{ sku: "D-1", name: "Standard", priceCents: 100, stock: 1 }],
    images: [{ url: "/media/abc", alt: "" }, { url: "/media/xyz", alt: "detail", isPrimary: true }] };
  const fields = productFields(form);
  assert.equal(fields.imageUrl, "/media/xyz"); // the primary photo is the card photo
  assert.deepEqual(
    fields.images.map((i) => [i.url, i.isPrimary, i.sortOrder]),
    [["/media/xyz", true, 0], ["/media/abc", false, 1]]
  );
  assert.equal(fields.images[0].alt, "detail");
  assert.equal(fields.images[1].alt, "Deck"); // an empty alt falls back to the product name
  assert.throws(() => productFields({ ...form, images: [{ url: "" }] }), /needs a photo/);
  assert.deepEqual(productFields({ ...form, images: [] }).images, []); // no photos is fine
  for (const url of ["javascript:alert(1)", "data:text/html,x", "//evil.example/x.png", "JaVaScRiPt:x"]) {
    assert.throws(() => productFields({ ...form, images: [{ url }] }), /Photos must be/, url);
  }
  for (const url of ["images/thumbs/a.webp", "/images/a.png", "https://cdn.example.com/a.jpg"]) {
    assert.equal(productFields({ ...form, images: [{ url }] }).imageUrl, url);
  }
});

if (db) {
  const { Product, Media, User, Category, Brand } = models;

  async function clean() {
    await Promise.all([Product, Media, User, Category, Brand].map((M) => M.deleteMany({})));
    await Category.create({ name: "Laptops", slug: "laptops" });
    await Brand.create({ name: "Acme", slug: "acme" });
    await User.create({ email: "admin@test.ph", passwordHash: await hashPassword("hunter2"), role: "admin", emailVerified: true });
  }

  // The whole round trip: sign in, upload, save a product with the photo, read it back.
  test("admins can upload photos that end up on the product", async () => {
    await clean();
    const server = app.listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const post = (path, body, headers = {}) => fetch(base + path, { method: "POST", headers, body });
    const json = { "Content-Type": "application/json" };
    try {
      // Uploading is admin-only; anything that is not an image is refused.
      assert.equal((await post("/media", PIXEL, { "Content-Type": "image/png" })).status, 401);
      const cookie = (await post("/api/auth/login", JSON.stringify({ email: "admin@test.ph", password: "hunter2" }), json))
        .headers.get("set-cookie").split(";")[0];
      const admin = { "Content-Type": "image/png", Cookie: cookie };
      assert.equal((await post("/media", "<b>hi</b>", { "Content-Type": "text/html", Cookie: cookie })).status, 415);

      // The stored bytes come back byte for byte, served from MongoDB.
      const upload = await (await post("/media?filename=dot.png", PIXEL, admin)).json();
      const served = await fetch(base + upload.url);
      assert.equal(served.status, 200);
      assert.equal(served.headers.get("content-type"), "image/png");
      assert.deepEqual(Buffer.from(await served.arrayBuffer()), PIXEL);

      // Saving a product with the photo sets its card image and gallery.
      const form = { name: "Test Deck", description: "", brand: "acme", category: "laptops",
        images: [{ url: upload.url, alt: "dot", isPrimary: true, dark: true }],
        variants: [{ sku: "TD-1", name: "Standard", priceCents: 99900, stock: 5 }] };
      const created = await (await post("/api/products", JSON.stringify(form), { ...json, Cookie: cookie })).json();
      assert.equal(created.imageUrl, upload.url);
      const catalog = await (await fetch(base + "/api/catalog")).json();
      const shown = catalog.products.find((p) => p.slug === "test-deck");
      assert.equal(shown.imageUrl, upload.url);
      assert.equal(shown.images[0].thumb, upload.url); // the storefront gallery reads thumb and full
      assert.equal(shown.images[0].full, upload.url);
      assert.equal(shown.images[0].credit, null);

      // A photo dropped from the product takes its upload with it; a kept one stays.
      const second = await (await post("/media?filename=two.png", PIXEL, admin)).json();
      const put = (body) => fetch(`${base}/api/products/${created._id}`, { method: "PUT", headers: { ...json, Cookie: cookie }, body: JSON.stringify(body) });
      await put({ ...form, images: [{ url: upload.url }, { url: second.url }] });
      await put({ ...form, images: [{ url: upload.url }] });
      assert.equal(await Media.countDocuments(), 1);
      assert.ok(await Media.findById(upload.id));

      // Deleting the product removes the last upload with it.
      await fetch(`${base}/api/products/${created._id}`, { method: "DELETE", headers: { Cookie: cookie } });
      assert.equal(await Media.countDocuments(), 0);
    } finally {
      server.close();
    }
  });
}

test("media tests close the database connection", async () => {
  if (db) await mongoose.disconnect();
});
