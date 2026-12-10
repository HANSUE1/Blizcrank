import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { app } from "../server/server.js";
import { mongoose } from "../server/db/index.js";
import { buildCatalog } from "../server/db/catalog.js";
import { productFields, slugify } from "../server/controllers/productController.js";

// Routes that read MongoDB only work when a MongoDB is reachable. Everything else
// (static-file rules, auth guards, input checks) must pass without one.
const db = await mongoose.connect(
  process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/blitzcrank_test",
  { serverSelectionTimeoutMS: 2000 }
).then(() => true, () => false);

// http.request sends the raw path; fetch would tidy "../" first.
const status = (port, path, { method = "GET", headers } = {}) => new Promise((resolve, reject) => {
  http.request({ host: "127.0.0.1", port, path, method, headers }, (res) => { res.resume(); resolve(res.statusCode); })
    .on("error", reject).end();
});

test("only storefront files are public; admin APIs need a session", async () => {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const { port } = server.address();
  const json = { "Content-Type": "application/json" };
  try {
    for (const p of ["/", "/index.html", "/shop", "/shop?q=1", "/styles.css", "/landing.css", "/js/main.js?v=3", "/js/landing.js"]) assert.equal(await status(port, p), 200, p);
    assert.equal(await status(port, "/shop/"), 301); // its relative paths only resolve without the slash
    for (const p of ["/.env", "/../.env", "/js/../.env", "/js/../../.env", "/js/..%2f..%2f.env", "/js/%2e%2e/%2e%2e/.env", "/js/..%5c..%5c.env",
      "/admin/../../.env", "/server.js", "/package.json", "/db/index.js", "/controllers/productController.js", "/admin/src/App.jsx", "/.git/config",
      "/server/server.js", "/server/data/catalog.json", "/js/catalog.json", "/public/index.html", "/tests/server.test.js"]) {
      const code = await status(port, p);
      const signIn = code === 302 && p.startsWith("/admin/"); // non-admins are sent to the store's sign-in
      assert.ok(code === 404 || code === 403 || code === 400 || signIn, `${p} returned ${code}`);
    }
    // Reading the catalog is public; changing it is not.
    if (db) {
      assert.equal(await status(port, "/api/products"), 200);
      assert.equal(await status(port, "/api/auth/me", { headers: { Cookie: "bz_session=forged" } }), 401);
    }
    assert.equal(await status(port, "/api/products", { method: "POST", headers: json }), 401);
    assert.equal(await status(port, "/api/users"), 401);
    assert.equal(await status(port, "/api/orders/000000000000000000000000", { method: "PATCH", headers: json }), 401);
    // Checkout needs an account.
    assert.equal(await status(port, "/api/orders", { method: "POST", headers: json }), 401);
  } finally {
    server.close();
    if (db) await mongoose.disconnect();
  }
});

test("product form data is checked and totals come from the variants", () => {
  const variant = (sku, priceCents, stock) => ({ sku, name: "Standard", priceCents, stock });
  const ok = productFields({ name: " Pad ", variants: [variant("a-1", 500, 2), variant("a-2", 300, 4)] });
  assert.deepEqual([ok.name, ok.priceCents, ok.fromPriceCents, ok.stock, ok.inStock, ok.variants[0].sku, ok.variants[0].isDefault],
    ["Pad", 500, 300, 6, true, "A-1", true]);

  const current = [{ _id: "x", sku: "KEEP", options: { ram: "16GB" }, isDefault: true }];
  const edited = productFields({ name: "P", variants: [variant("new", 1, 1), { ...variant("CHANGED", 9, 0), _id: "x" }] }, current);
  assert.deepEqual([edited.variants[1].sku, edited.variants[1].options.ram, edited.variants[1].inStock, edited.priceCents], ["KEEP", "16GB", false, 9]);

  for (const body of [undefined, { name: "x" }, { name: "", variants: [variant("a", 1, 1)] }, { name: { $ne: 1 }, variants: [variant("a", 1, 1)] },
    { name: "x", variants: [null] }, { name: "x", variants: [variant("a", -1, 1)] }, { name: "x", variants: [variant("a", 1.5, 1)] },
    { name: "x", variants: [variant("a", "1", 1)] }, { name: "x", variants: [variant("a", 1, NaN)] }, { name: "x", variants: [variant("a", 1, 1), variant("A", 1, 1)] },
    { name: "x", variants: [{ ...variant("a", 5, 1), compareAtCents: 5 }] }]) {
    assert.throws(() => productFields(body), { status: 400 });
  }
  assert.equal(slugify("ROG Strix — 16\""), "rog-strix-16");
});

test("database values win; photos and numeric variant ids come from catalog.json", () => {
  const fallback = {
    products: [{ slug: "a", imageUrl: "a.webp", images: [{ url: "a.webp" }], look: { summary: "s" }, variants: [{ id: 7, sku: "A-1", priceCents: 1 }] }],
    categories: [{ slug: "x", children: [] }, { slug: "y", children: [{ slug: "z" }] }],
  };
  const doc = (slug, sku) => ({
    slug, categorySlug: "z", topCategorySlug: "y", priceCents: 5, imageUrl: null, defaultVariantId: "v2",
    variants: [{ _id: "v1", sku, priceCents: 5 }, { _id: "v2", sku: `${sku}-B`, priceCents: 6 }],
  });
  const out = buildCatalog({
    products: [doc("a", "A-1"), doc("new", "N-1"), { slug: "empty", variants: [] }],
    categories: [{ _id: 2, slug: "y", parentId: null }, { _id: 1, slug: "x", parentId: null }, { _id: 3, slug: "z", parentId: 2 }],
    brands: [],
    rates: [],
    banners: [{ title: "old", endDate: new Date(0) }, { title: "live" }],
  }, fallback);

  const [a, fresh] = out.products;
  assert.equal(out.products.length, 2);
  assert.deepEqual([a.variants[0].id, a.variants[0].priceCents, a.imageUrl, a.look.summary], [7, 5, "a.webp", "s"]);
  assert.deepEqual([fresh.variants[0].id, fresh.defaultVariantId, fresh.images], ["v1", "v2", []]);
  assert.deepEqual(out.categories.map((c) => [c.slug, c.children.map((x) => x.slug)]), [["x", []], ["y", ["z"]]]);
  assert.deepEqual(out.categories.map((c) => c.productCount), [0, 2]);
  assert.deepEqual(out.banners.map((b) => b.title), ["live"]);
});

test("sale labels, stock and release dates follow the stored product", () => {
  const doc = (fields) => ({ slug: "s", badge: "sale", badgeLabel: "-50% Off", priceCents: 90, compareAtCents: 100, variants: [{ _id: "v", sku: "S", priceCents: 90, stock: 2 }], ...fields });
  const build = (fields) => buildCatalog({ products: [doc(fields)], categories: [], brands: [], rates: [], banners: [] }, { products: [], categories: [] }).products[0];
  const label = (p) => [p.badge, p.badgeLabel, p.compareAtCents];

  assert.deepEqual(label(build()), ["sale", "-10% Off", 100]);
  assert.deepEqual(label(build({ compareAtCents: null })), [null, null, null]);
  assert.deepEqual(label(build({ priceCents: 120 })), [null, null, null]);
  assert.deepEqual(label(build({ badge: "hot", badgeLabel: "Hot" })), ["hot", "Hot", 100]);
  assert.equal(build({ stock: 99 }).stock, 2);
  assert.equal(build({ releaseDate: new Date("2026-12-12") }).releaseDate, "2026-12-12");
});
