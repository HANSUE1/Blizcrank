import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, addToCart, setQty, refreshCart, setRegion, loadCatalog, loadSaved, setUser, toggleWish, refreshSession, LAST_DETAILS_KEY } from "../public/js/store.js";
import { fmtDate } from "../public/js/util.js";

const saved = new Map();
let full = false;
globalThis.localStorage = {
  getItem: (k) => saved.get(k) ?? null,
  setItem: (k, v) => { if (full) throw new Error("QuotaExceededError"); saved.set(k, v); },
  removeItem: (k) => saved.delete(k),
};

beforeEach(() => {
  saved.clear();
  full = false;
  const product = {
    slug: "pad", name: "Pad", images: [], card: {},
    variants: [{ id: 1, oid: "a".repeat(24), name: "Standard", priceCents: 1000, stock: 4, inStock: true }, { id: 2, oid: "b".repeat(24), name: "Gold", priceCents: 2000, stock: 0, inStock: false }],
  };
  Object.assign(state, {
    products: [product], bySlug: { pad: product }, region: null,
    rates: [{ region: "Luzon", feeCents: 500, freeOverCents: 3000, etaDays: [1, 2] }],
  });
  refreshCart();
});

test("dates accept a calendar day and an ISO timestamp", () => {
  assert.match(fmtDate("2026-12-12"), /Dec 12, 2026/);
  assert.match(fmtDate("2026-12-12T12:00:00.000Z"), /Dec 1[123], 2026/);
  assert.equal(fmtDate(null), "");
});

test("the cart never holds more than the stock", () => {
  addToCart(1, 3);
  assert.throws(() => addToCart(1, 2), /Only 4 available, and 3 already/);
  assert.throws(() => addToCart(2), /Only 0 available/);
  assert.equal(state.cart.itemCount, 3);
  setQty(1, 0);
  assert.equal(state.cart.items.length, 0);
});

test("cart lines carry the database id that checkout sends", () => {
  addToCart(1, 2);
  assert.deepEqual(state.cart.items.map((i) => [i.variantId, i.oid, i.quantity]), [[1, "a".repeat(24), 2]]);
});

test("a variant removed from the store is flagged, not replaced by another one", () => {
  saved.set("blitzcrank-cart", JSON.stringify([{ variantId: "gone", productSlug: "pad", quantity: 1 }, { variantId: 1, productSlug: "gone", quantity: 1 }]));
  refreshCart();
  const [line, ...rest] = state.cart.items;
  assert.deepEqual([line.available, line.inStock, line.lineTotalCents, rest.length, state.cart.subtotalCents], [false, false, 0, 0, 0]);
});

test("shipping is free from the region's threshold", () => {
  addToCart(1, 2);
  assert.equal(state.cart.shippingCents, null);
  setRegion("Luzon");
  assert.deepEqual([state.cart.shippingCents, state.cart.totalCents], [500, 2500]);
  setQty(1, 3);
  assert.deepEqual([state.cart.shippingCents, state.cart.totalCents], [0, 3000]);
});

test("placing an order clears the cart once the server accepts it", async () => {
  addToCart(1);
  const bodies = [];
  globalThis.fetch = async (path, options = {}) => {
    assert.match(path, /api\/orders$/);
    bodies.push(JSON.parse(options.body));
    return { ok: true, status: 201, json: async () => ({ orderNumber: "BZ-TEST" }) };
  };
  const { placeOrder } = await import("../public/js/store.js");
  const order = await placeOrder({ items: [{ variantId: 1, quantity: 1 }] });
  delete globalThis.fetch;
  assert.equal(order.orderNumber, "BZ-TEST");
  assert.deepEqual([bodies[0].items, state.cart.itemCount], [[{ variantId: 1, quantity: 1 }], 0]);
  assert.equal(saved.get("blitzcrank-cart"), "[]");
});

test("signing in moves the guest's cart and wishlist into the account; signing out leaves nothing behind", async () => {
  const product = state.bySlug.pad;
  const sent = [];
  globalThis.fetch = async (url, { method = "GET", body } = {}) => {
    sent.push({ url, method, body: body && JSON.parse(body) });
    const reply = url === "api/catalog" ? { products: [product], categories: [], banners: [], brands: [], rates: state.rates }
      : url === "api/auth/me/saved" ? { cart: [{ variantId: "a".repeat(24), productSlug: "pad", quantity: 1 }], wishlist: ["old"] }
      : {};
    return { ok: true, status: 200, json: async () => reply };
  };
  await loadCatalog();

  // A guest fills the cart and wishlist, and checks out once.
  addToCart(1, 2);
  toggleWish("pad");
  localStorage.setItem(LAST_DETAILS_KEY, JSON.stringify({ email: "guest@example.com" }));

  state.user = { id: "u1" };
  await loadSaved();
  assert.deepEqual(state.cart.items.map((i) => [i.variantId, i.quantity]), [[1, 3]]); // 1 saved + 2 from the guest
  assert.deepEqual(Object.keys(state.wished).sort(), ["old", "pad"]);
  assert.deepEqual(sent.find((r) => r.url === "api/auth/me/cart").body, { items: [{ variantId: "a".repeat(24), quantity: 3 }] });
  assert.deepEqual(JSON.parse(saved.get("blitzcrank-cart")), []); // the browser no longer holds it
  assert.equal(saved.has(LAST_DETAILS_KEY), false);

  // Changes save to the account, not the browser.
  sent.length = 0;
  setQty(1, 1);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(sent.map((r) => [r.method, r.url, r.body]), [["PUT", "api/auth/me/cart", { items: [{ variantId: "a".repeat(24), quantity: 1 }] }]]);
  assert.deepEqual(JSON.parse(saved.get("blitzcrank-cart")), []);

  // The next person on this browser starts empty.
  setUser(null);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual([state.cart.items.length, Object.keys(state.wished).length], [0, 0]);
});

test("the session is re-checked with the server: a stale admin copy never outlives the real session", async () => {
  const reply = (status, body) => async () => ({ ok: status < 400, status, json: async () => body });
  state.user = { id: "a1", role: "admin" };

  globalThis.fetch = reply(200, { id: "c1", role: "customer" }); // another tab signed in a customer
  await refreshSession();
  assert.deepEqual([state.user.id, state.user.role], ["c1", "customer"]);

  state.user = { id: "a1", role: "admin" };
  globalThis.fetch = reply(200, { id: "a1", role: "customer" }); // demoted
  await refreshSession();
  assert.equal(state.user.role, "customer");

  globalThis.fetch = reply(401, { error: "Please sign in." }); // signed out elsewhere
  await refreshSession();
  assert.equal(state.user, null);

  state.user = { id: "a1", role: "admin" };
  globalThis.fetch = async () => { throw new TypeError("Failed to fetch"); }; // offline: keep browsing as-is
  await refreshSession();
  assert.equal(state.user.id, "a1");
  state.user = null;
  await new Promise((r) => setTimeout(r, 0));
});
