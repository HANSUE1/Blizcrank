// Checkout, stock and account rules, run against a throwaway local MongoDB database.
// Skipped when no MongoDB is reachable. Never point TEST_MONGODB_URI at a real store: the database is dropped.

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { app } from "../server/server.js";
import { mongoose, models } from "../server/db/index.js";

const { Product, ShippingRate, User, Order, NewsletterSubscriber, Cart, Category } = models;
const URI = process.env.TEST_MONGODB_URI || "mongodb://127.0.0.1:27017/blitzcrank_test_checkout";
const db = await mongoose.connect(URI, { serverSelectionTimeoutMS: 2000 }).then(() => true, () => false);
const skip = db ? false : "no local MongoDB";

let server;
let base;
let buyer; // a signed-in customer: checkout needs an account

before(async () => {
  if (!db) return;
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(models).map((m) => m.init())); // unique indexes exist before the tests race
  await ShippingRate.create({ region: "Metro Manila", feeCents: 15000, freeOverCents: null, etaDays: [1, 2] });
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}/api`;
  buyer = client();
  await buyer("/auth/register", { method: "POST", body: { email: "buyer@example.com", password: "buyer-pass-1" } });
});

after(async () => {
  server?.close();
  if (db) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

// A tiny client that keeps its own session cookie.
function client() {
  let cookie = "";
  return async (path, { method = "GET", body } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { ...(body && { "Content-Type": "application/json" }), ...(cookie && { Cookie: cookie }) },
      body: body && JSON.stringify(body),
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: res.status, body: res.status === 204 ? null : await res.json() };
  };
}

async function adminClient(email) {
  const api = client();
  await api("/auth/register", { method: "POST", body: { email, password: "admin-pass-1" } });
  await User.updateOne({ email }, { role: "admin" });
  await api("/auth/login", { method: "POST", body: { email, password: "admin-pass-1" } }); // sessions are cut on role change
  return api;
}

async function productWithStock(sku, stock) {
  const p = await Product.create({
    slug: sku.toLowerCase(), name: `Item ${sku}`, priceCents: 1000, fromPriceCents: 1000, stock, inStock: stock > 0,
    variants: [{ sku, name: "Standard", priceCents: 1000, stock, inStock: stock > 0 }],
  });
  return { product: p, variantId: String(p.variants[0]._id) };
}

const stockOf = async (id) => (await Product.findById(id).lean()).variants[0].stock;

const orderBody = (variantId, quantity = 1) => ({
  items: [{ variantId, quantity }], paymentProvider: "cod",
  shippingAddress: { recipientName: "Ana", phone: "0917", line1: "1 Street", city: "Pasig", province: "NCR", postalCode: "1600", region: "Metro Manila" },
});

test("checkout accepts cod and gcash, rejects removed payment methods", { skip }, async () => {
  const { variantId } = await productWithStock("PAY-1", 3);
  const gcash = await buyer("/orders", { method: "POST", body: { ...orderBody(variantId), paymentProvider: "gcash" } });
  assert.equal(gcash.status, 201);
  assert.equal(gcash.body.payments[0].provider, "gcash");
  for (const provider of ["maya", "stripe", "paypal"]) {
    const res = await buyer("/orders", { method: "POST", body: { ...orderBody(variantId), paymentProvider: provider } });
    assert.equal(res.status, 400, `${provider} should be rejected`);
  }
});

test("checkout needs a signed-in account, and the order takes the account's email", { skip }, async () => {
  const { variantId } = await productWithStock("AUTH-1", 2);
  assert.equal((await client()("/orders", { method: "POST", body: orderBody(variantId) })).status, 401);
  const { status, body } = await buyer("/orders", { method: "POST", body: { ...orderBody(variantId), email: "someone-else@example.com" } });
  assert.equal(status, 201);
  assert.equal(body.email, "buyer@example.com");
  assert.equal((await client()("/orders/lookup?orderNumber=x&email=buyer@example.com")).status, 401); // guest lookup is gone
});

test("another shopper's order answers like a missing one", { skip }, async () => {
  const { variantId } = await productWithStock("PROBE-1", 1);
  const { body: order } = await buyer("/orders", { method: "POST", body: orderBody(variantId) });
  const other = client();
  await other("/auth/register", { method: "POST", body: { email: "prober@example.com", password: "prober-pass-1" } });
  const theirs = await other(`/orders/${order.orderNumber}`);
  const missing = await other("/orders/BZ-00000000");
  assert.deepEqual([theirs.status, theirs.body], [missing.status, missing.body]);
  assert.equal(theirs.status, 404);
  assert.equal((await buyer(`/orders/${order.orderNumber}`)).status, 200);
});

test("two shoppers racing for the last unit: exactly one gets it", { skip }, async () => {
  const { product, variantId } = await productWithStock("RACE-1", 1);
  const results = await Promise.all([1, 2, 3].map(() => buyer("/orders", { method: "POST", body: orderBody(variantId) })));
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409, 409]);
  const after = await Product.findById(product._id).lean();
  assert.deepEqual([after.variants[0].stock, after.variants[0].inStock, after.stock, after.inStock], [0, false, 0, false]);
  assert.equal(await Order.countDocuments({ "items.variantId": product.variants[0]._id }), 1);
});

test("an order for several lines takes all of the stock or none of it", { skip }, async () => {
  const a = await productWithStock("ALL-A", 5);
  const b = await productWithStock("ALL-B", 1);
  const res = await buyer("/orders", { method: "POST", body: { ...orderBody(a.variantId, 2), items: [{ variantId: a.variantId, quantity: 2 }, { variantId: b.variantId, quantity: 2 }] } });
  assert.equal(res.status, 409);
  assert.deepEqual([await stockOf(a.product._id), await stockOf(b.product._id)], [5, 1]);
});

test("cancelling, reopening and cancelling again never inflates stock", { skip }, async () => {
  const admin = await adminClient("stock-admin@example.com");
  const { product, variantId } = await productWithStock("CYCLE-1", 1);
  const order = (await buyer("/orders", { method: "POST", body: orderBody(variantId) })).body;
  const setStatus = (status) => admin(`/orders/${order._id}`, { method: "PATCH", body: { status } });

  assert.equal((await setStatus("cancelled")).status, 200);
  assert.equal(await stockOf(product._id), 1);
  assert.equal((await setStatus("pending")).status, 200);
  assert.equal(await stockOf(product._id), 0);
  assert.equal((await setStatus("cancelled")).status, 200);
  assert.equal(await stockOf(product._id), 1);

  // Reopening after the unit sold to someone else is refused, and the order stays cancelled.
  assert.equal((await buyer("/orders", { method: "POST", body: orderBody(variantId) })).status, 201);
  assert.equal((await setStatus("pending")).status, 409);
  assert.equal((await Order.findById(order._id).lean()).status, "cancelled");
  assert.equal(await stockOf(product._id), 0);
});

test("deleting an order returns stock only if the goods never left", { skip }, async () => {
  const admin = await adminClient("delete-admin@example.com");
  const { product, variantId } = await productWithStock("DEL-1", 2);
  const place = async () => (await buyer("/orders", { method: "POST", body: orderBody(variantId) })).body;
  const shipped = await place();
  const pending = await place();
  await admin(`/orders/${shipped._id}`, { method: "PATCH", body: { status: "shipped" } });
  assert.equal((await admin(`/orders/${shipped._id}`, { method: "DELETE" })).status, 204);
  assert.equal(await stockOf(product._id), 0);
  assert.equal((await admin(`/orders/${pending._id}`, { method: "DELETE" })).status, 204);
  assert.equal(await stockOf(product._id), 1);
});

test("saving an order with blank tracking fields adds no shipment", { skip }, async () => {
  const admin = await adminClient("ship-admin@example.com");
  const { variantId } = await productWithStock("SHIP-1", 1);
  const order = (await buyer("/orders", { method: "POST", body: orderBody(variantId) })).body;
  const saved = await admin(`/orders/${order._id}`, { method: "PATCH", body: { status: "paid", carrier: "", trackingNumber: "", shipmentStatus: "pending" } });
  assert.deepEqual([saved.status, saved.body.shipments.length], [200, 0]);
});

test("a refused order update leaves stock untouched", { skip }, async () => {
  const admin = await adminClient("refused-admin@example.com");
  const { product, variantId } = await productWithStock("REFUSE-1", 1);
  const order = (await buyer("/orders", { method: "POST", body: orderBody(variantId) })).body;
  const res = await admin(`/orders/${order._id}`, { method: "PATCH", body: { status: "cancelled", shipmentStatus: "lost-in-space" } });
  assert.equal(res.status, 400);
  assert.equal((await Order.findById(order._id).lean()).status, "pending");
  assert.equal(await stockOf(product._id), 0); // still held by the open order
});

test("passwords are used exactly as typed, spaces included", { skip }, async () => {
  const api = client();
  assert.equal((await api("/auth/register", { method: "POST", body: { email: "space@example.com", password: "  two words  " } })).status, 201);
  assert.equal((await client()("/auth/login", { method: "POST", body: { email: "space@example.com", password: "  two words  " } })).status, 200);
  assert.equal((await client()("/auth/login", { method: "POST", body: { email: "space@example.com", password: "two words" } })).status, 401);
  assert.equal((await client()("/auth/register", { method: "POST", body: { email: "long@example.com", password: "x".repeat(201) } })).status, 400);
});

test("repeated wrong passwords lock that email for a while", { skip }, async () => {
  await client()("/auth/register", { method: "POST", body: { email: "locked@example.com", password: "right-pass-1" } });
  for (let i = 0; i < 10; i++) {
    assert.equal((await client()("/auth/login", { method: "POST", body: { email: "locked@example.com", password: "wrong-pass" } })).status, 401);
  }
  assert.equal((await client()("/auth/login", { method: "POST", body: { email: "locked@example.com", password: "right-pass-1" } })).status, 429);
});

test("admins can read and edit accounts but never see password hashes", { skip }, async () => {
  const admin = await adminClient("viewer-admin@example.com");
  const target = (await client()("/auth/register", { method: "POST", body: { email: "target@example.com", password: "target-pass" } })).body;
  const read = await admin(`/users/${target.id}`);
  const edited = await admin(`/users/${target.id}`, { method: "PATCH", body: { firstName: "Tess" } });
  const list = await admin("/users");
  assert.deepEqual([read.status, edited.status, edited.body.firstName], [200, 200, "Tess"]);
  for (const user of [read.body, edited.body, ...list.body]) assert.equal("passwordHash" in user, false);
});

test("only the superadmin grants, revokes or touches admin access", { skip }, async () => {
  const boss = await adminClient("boss@example.com");
  await User.updateOne({ email: "boss@example.com" }, { isSuperAdmin: true });
  const staff = await adminClient("staff@example.com");
  const staffId = (await staff("/auth/me")).body.id;
  const shopper = (await client()("/auth/register", { method: "POST", body: { email: "shopper@example.com", password: "shopper-pass" } })).body;
  const patch = (api, id, body) => api(`/users/${id}`, { method: "PATCH", body }).then((r) => r.status);

  // A regular admin edits customers but cannot grant admin, nor change or delete an admin.
  assert.equal(await patch(staff, shopper.id, { firstName: "Sam" }), 200);
  assert.equal(await patch(staff, shopper.id, { role: "admin" }), 403);
  const bossId = (await boss("/auth/me")).body.id;
  assert.equal(await patch(staff, bossId, { firstName: "X" }), 403);
  assert.equal((await staff(`/users/${bossId}`, { method: "DELETE" })).status, 403);
  assert.equal((await staff("/auth/me")).body.isSuperAdmin, false);

  // The superadmin grants and revokes admin access.
  assert.equal(await patch(boss, shopper.id, { role: "admin" }), 200);
  assert.equal(await patch(boss, shopper.id, { role: "customer" }), 200);
  assert.equal(await patch(boss, staffId, { role: "customer" }), 200);
  assert.equal((await User.findOne({ email: "staff@example.com" })).role, "customer");
});

test("newsletter sign-ups are stored once per address", { skip }, async () => {
  for (const email of ["News@Example.com", "news@example.com"]) {
    assert.equal((await client()("/newsletter", { method: "POST", body: { email } })).status, 201);
  }
  assert.equal((await client()("/newsletter", { method: "POST", body: { email: "nope" } })).status, 400);
  assert.equal(await NewsletterSubscriber.countDocuments({ email: "news@example.com" }), 1);
});

test("the storefront catalog gives every variant the id that checkout accepts", { skip }, async () => {
  await productWithStock("CAT-1", 3);
  const catalog = await client()("/catalog");
  const variant = catalog.body.products.find((p) => p.slug === "cat-1").variants[0];
  assert.match(variant.oid, /^[0-9a-f]{24}$/);
  assert.equal((await buyer("/orders", { method: "POST", body: orderBody(variant.oid) })).status, 201);
});

test("each account has its own cart and wishlist; nobody can read another's", { skip }, async () => {
  const { variantId } = await productWithStock("SAVE-1", 5);
  const ana = client();
  const ben = client();
  await ana("/auth/register", { method: "POST", body: { email: "ana-saved@example.com", password: "ana-pass-1" } });
  const benUser = (await ben("/auth/register", { method: "POST", body: { email: "ben-saved@example.com", password: "ben-pass-1" } })).body;

  assert.equal((await client()("/auth/me/saved")).status, 401); // guests keep theirs in the browser
  const put = await ana("/auth/me/cart", { method: "PUT", body: { items: [{ variantId, quantity: 2 }, { variantId: "0".repeat(24), quantity: 1 }] } });
  assert.deepEqual(put.body.cart, [{ variantId, productSlug: "save-1", quantity: 2 }]); // a variant no longer sold is dropped
  assert.deepEqual((await ana("/auth/me/wishlist", { method: "PUT", body: { slugs: ["save-1", "save-1", "no-such-product"] } })).body.wishlist, ["save-1"]);

  assert.deepEqual((await ben("/auth/me/saved")).body, { cart: [], wishlist: [] });
  const again = client(); // a new sign-in, as on another device
  await again("/auth/login", { method: "POST", body: { email: "ana-saved@example.com", password: "ana-pass-1" } });
  assert.deepEqual((await again("/auth/me/saved")).body, { cart: [{ variantId, productSlug: "save-1", quantity: 2 }], wishlist: ["save-1"] });

  for (const body of [{}, { items: "x" }, { items: [{ variantId, quantity: 0 }] }, { items: [{ variantId, quantity: 1.5 }] }]) {
    assert.equal((await ana("/auth/me/cart", { method: "PUT", body })).status, 400, JSON.stringify(body));
  }
  assert.equal((await ana("/auth/me/wishlist", { method: "PUT", body: { slugs: "save-1" } })).status, 400);

  // Deleting an account takes its saved cart with it.
  await ben("/auth/me/cart", { method: "PUT", body: { items: [{ variantId, quantity: 1 }] } });
  const admin = await adminClient("saved-admin@example.com");
  assert.equal((await admin(`/users/${benUser.id}`, { method: "DELETE" })).status, 204);
  assert.equal(await Cart.countDocuments({ userId: benUser.id }), 0);
});

test("a profile update changes only the fields sent", { skip }, async () => {
  const api = client();
  await api("/auth/register", { method: "POST", body: { email: "patch@example.com", password: "patch-pass", firstName: "Pat", lastName: "Cruz" } });
  const res = await api("/auth/me", { method: "PATCH", body: { phone: "0917 000 0000" } });
  assert.deepEqual([res.body.firstName, res.body.lastName, res.body.phone], ["Pat", "Cruz", "0917 000 0000"]);
});

test("malformed ids and cookies get clean errors, not crashes", { skip }, async () => {
  const admin = await adminClient("ids-admin@example.com");
  assert.equal((await client()("/products/not-an-id")).status, 404);
  assert.equal((await admin("/products/not-an-id", { method: "DELETE" })).status, 404);
  assert.equal((await admin("/auth/me/addresses/not-an-id", { method: "DELETE" })).status, 404);
  const res = await fetch(`${base}/auth/logout`, { method: "POST", headers: { Cookie: "bz_session=%E0%A4%A" } });
  assert.equal(res.status, 200);
});

test("the admin page is served to admins only", { skip }, async () => {
  const page = (cookie) => fetch(base.replace(/\/api$/, "/admin/"), { redirect: "manual", headers: cookie ? { Cookie: cookie } : {} });
  const signIn = async (email, password, role) => {
    await client()("/auth/register", { method: "POST", body: { email, password } });
    if (role) await User.updateOne({ email }, { role });
    const res = await fetch(`${base}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
    return res.headers.get("set-cookie").split(";")[0];
  };
  for (const cookie of [null, "bz_session=forged", await signIn("shopper-page@example.com", "shopper-pass"), await signIn("student-page@example.com", "student-pass", "student")]) {
    const res = await page(cookie);
    assert.deepEqual([res.status, res.headers.get("location")], [302, "/shop#account"], String(cookie));
  }
  const admin = await page(await signIn("page-admin@example.com", "admin-pass-1", "admin"));
  assert.deepEqual([admin.status, admin.headers.get("cache-control")], [200, "no-store"]);
});

test("the overview's figures count kept orders by day, split collected from still to collect", { skip }, async () => {
  const admin = await adminClient("stats-admin@example.com");
  assert.equal((await buyer("/orders/stats")).status, 403);
  await Category.create({ slug: "stats-mice", name: "Stats mice" });
  const { product, variantId } = await productWithStock("STATS-1", 10);
  await Product.updateOne({ _id: product._id }, { categorySlug: "stats-mice" });
  const before = (await admin("/orders/stats?days=7")).body;

  const kept = (await buyer("/orders", { method: "POST", body: orderBody(variantId, 2) })).body;
  const paid = (await buyer("/orders", { method: "POST", body: orderBody(variantId, 1) })).body;
  const dropped = (await buyer("/orders", { method: "POST", body: orderBody(variantId, 3) })).body;
  await admin(`/orders/${paid._id}`, { method: "PATCH", body: { paymentStatus: "paid" } });
  await admin(`/orders/${dropped._id}`, { method: "PATCH", body: { status: "cancelled" } });
  // an order from 10 days ago belongs to the previous 7-day window, not this one
  await Order.updateOne({ _id: kept._id }, { placedAt: new Date(Date.now() - 10 * 86_400_000) });

  const { status, body } = await admin("/orders/stats?days=7");
  assert.equal(status, 200);
  assert.equal(body.columns.length, 7);
  assert.equal(body.totals.orders - before.totals.orders, 1);
  assert.equal(body.totals.revenueCents - before.totals.revenueCents, paid.totalCents);
  assert.equal(body.previous.orders - before.previous.orders, 1);
  const today = body.columns.at(-1);
  const todayBefore = before.columns.at(-1);
  assert.equal(today.collectedCents - todayBefore.collectedCents, paid.totalCents);
  assert.equal(today.toCollectCents - todayBefore.toCollectCents, 0);
  assert.deepEqual(body.categories.find((x) => x.name === "Stats mice"), { name: "Stats mice", units: 1, revenueCents: 1000 });
  assert.equal(body.toFulfil - before.toFulfil, 2); // the cancelled order is no longer waiting

  const weeks = (await admin("/orders/stats?days=84")).body;
  assert.deepEqual([weeks.days, weeks.step, weeks.columns.length], [84, 7, 12]);
  assert.equal((await admin("/orders/stats?days=5")).body.days, 30); // unknown ranges fall back to 30 days
});
