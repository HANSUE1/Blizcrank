// App state + actions. Components subscribe with on("cart" | "wishlist" | "user" | "sync-error", fn).
// Catalog, orders and accounts come from the server (MongoDB). The cart and wishlist belong to the
// signed-in account (saved on the server); a guest's stay in this browser until they sign in.

export const state = {
  products: [],        // product cards from api/catalog
  bySlug: {},
  categories: [],      // tree from api/catalog
  categoryName: {},    // slug -> name (incl. children)
  banners: [],
  brands: [],
  rates: [],           // shipping rates
  cart: null,          // client-side cart quote
  region: null,        // chosen shipping region
  wished: {},          // slug -> true
  user: null,          // signed-in account from api/auth/me, or null
  syncError: "",       // why the last save to the account failed
};

const listeners = {};
export const on = (evt, fn) => (listeners[evt] = listeners[evt] || []).push(fn);
const emit = (evt) => (listeners[evt] || []).forEach((fn) => fn());

// ---- server API ---------------------------------------------------------------

export async function api(path, { method = "GET", body } = {}) {
  let res;
  try {
    res = await fetch(`api/${path}`, {
      method,
      headers: body && { "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error("Can't reach the store. Check your connection and try again.");
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { status: res.status });
  return data;
}

// ---- localStorage ------------------------------------------------------------

const PREFS_KEY = "blitzcrank-state";
const CART_KEY = "blitzcrank-cart";
// A guest's last checkout details. Cleared on sign-in, so the next person on this browser never sees them.
export const LAST_DETAILS_KEY = "blitzcrank-last-details";

export function readStored(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}

// False when the browser blocks storage or it is full.
export function writeStored(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

const readPrefs = () => readStored(PREFS_KEY, {});
const writePrefs = (patch) => writeStored(PREFS_KEY, { ...readPrefs(), ...patch });

// ---- catalog -------------------------------------------------------------------

export async function loadCatalog() {
  const res = await fetch("api/catalog");
  if (!res.ok) throw new Error("Catalog unavailable");
  const data = await res.json();
  state.products = data.products;
  state.bySlug = Object.fromEntries(data.products.map((x) => [x.slug, x]));
  state.categories = data.categories;
  const walk = (list) => list.forEach((cat) => { state.categoryName[cat.slug] = cat.name; walk(cat.children); });
  walk(data.categories);
  state.banners = data.banners;
  state.brands = data.brands;
  state.rates = data.rates;
  catalogReady = true;
  const saved = readPrefs().region;
  state.region = state.rates.some((x) => x.region === saved) ? saved : null;
  emit("catalog");
}

// ---- cart ----------------------------------------------------------------------

export const MAX_QTY = 99;

// Signed in: the account's cart, held here and saved to the server. Guest: read from this browser each time,
// so a change made in another tab shows up.
let accountCart = [];
const readCart = () => (state.user ? accountCart.map((i) => ({ ...i })) : readStored(CART_KEY, []));

function writeCart(items) {
  if (state.user) {
    accountCart = items;
    saveToAccount("auth/me/cart", () => ({ items: toServerCart(accountCart) }));
  } else if (!writeStored(CART_KEY, items)) {
    throw new Error("Your browser is blocking storage, so the cart cannot be saved.");
  }
}

// Stands in for a variant that was removed from the store after it went in the cart.
const REMOVED_VARIANT = { name: "Option no longer sold", priceCents: 0, stock: 0, inStock: false };

function computeQuote(saved) {
  const items = saved.flatMap((ci) => {
    const p = state.bySlug[ci.productSlug];
    if (!p) return [];
    const found = p.variants.find((x) => x.id === ci.variantId);
    const v = found ?? REMOVED_VARIANT;
    return {
      variantId: ci.variantId,
      oid: found?.oid,
      productName: p.name,
      variantName: v.name,
      quantity: ci.quantity,
      lineTotalCents: v.priceCents * ci.quantity,
      stock: v.stock,
      available: Boolean(found),
      inStock: v.inStock && v.stock >= ci.quantity,
      card: p.card,
      imageUrl: p.images.find((i) => !i.variantId || i.variantId === ci.variantId)?.thumb || null,
    };
  });

  const subtotalCents = items.reduce((s, i) => s + i.lineTotalCents, 0);
  const itemCount = items.reduce((s, i) => s + i.quantity, 0);

  const shipping = state.rates.find((r) => r.region === state.region) ?? null;
  let shippingCents = null;
  if (shipping) {
    const free = shipping.freeOverCents !== null && subtotalCents >= shipping.freeOverCents;
    shippingCents = !items.length || free ? 0 : shipping.feeCents;
  }

  const totalCents = subtotalCents + (shippingCents || 0);
  const taxCents = Math.round((totalCents * 12) / 112); // prices already include 12% VAT
  return { items, itemCount, subtotalCents, shipping, shippingCents, taxCents, totalCents };
}

export function refreshCart() {
  state.cart = computeQuote(readCart());
  emit("cart");
}

export function setRegion(region) {
  state.region = region || null;
  writePrefs({ region: state.region });
  refreshCart();
}

export function addToCart(variantId, quantity = 1) {
  const product = state.products.find((x) => x.variants.some((v) => v.id === variantId));
  if (!product) throw new Error("Product not found");
  const items = readCart();
  const existing = items.find((i) => i.variantId === variantId);
  const inCart = existing?.quantity ?? 0;
  const max = Math.min(MAX_QTY, product.variants.find((v) => v.id === variantId).stock);
  if (inCart + quantity > max) {
    throw new Error(`Only ${max} available${inCart ? `, and ${inCart} already in your cart` : ""}.`);
  }
  if (existing) existing.quantity += quantity;
  else items.push({ variantId, productSlug: product.slug, quantity });
  writeCart(items);
  refreshCart();
}

export function setQty(variantId, quantity) {
  const items = readCart();
  const item = items.find((i) => i.variantId === variantId);
  if (item) {
    item.quantity = Math.min(MAX_QTY, quantity);
    writeCart(items.filter((i) => i.quantity > 0));
  }
  refreshCart();
}

export const removeItem = (variantId) => setQty(variantId, 0);

// ---- account --------------------------------------------------------------------

export async function loadSession() {
  try {
    state.user = await api("auth/me");
  } catch {
    state.user = null; // offline or signed out: browsing continues
  }
  emit("user");
}

// Asks the server who is signed in now. The cookie is shared by every tab, so another tab may have
// signed in someone else, or an admin may have changed this account's role. Offline: keep what we have.
export async function refreshSession() {
  try {
    const user = await api("auth/me");
    const sameRole = user.id === state.user?.id && user.role === state.user?.role;
    if (!sameRole) setUser(user);
  } catch (err) {
    if (err.status === 401 && state.user) setUser(null);
  }
}

// Profile and address edits pass the same account back; only a different account swaps the cart and wishlist.
export function setUser(user) {
  const switched = (state.user?.id ?? null) !== (user?.id ?? null);
  state.user = user;
  emit("user");
  if (switched) loadSaved().catch(syncFailed);
}

export async function logout() {
  await api("auth/logout", { method: "POST" }).catch(() => {});
  setUser(null);
}

// ---- per-account cart and wishlist -------------------------------------------------

let catalogReady = false; // server carts name variants by database id, which only the catalog maps
let accountLoaded = false; // never overwrite the server copy with a cart that failed to load

function syncFailed(err) {
  state.syncError = err.message;
  emit("sync-error");
}

const variantOf = (slug, test) => state.bySlug[slug]?.variants.find(test);
const toServerCart = (items) => items.flatMap((i) => {
  const v = variantOf(i.productSlug, (x) => x.id === i.variantId);
  return v?.oid ? [{ variantId: v.oid, quantity: i.quantity }] : [];
});
const fromServerCart = (lines) => lines.flatMap((l) => {
  const v = variantOf(l.productSlug, (x) => x.oid === l.variantId);
  return v ? [{ variantId: v.id, productSlug: l.productSlug, quantity: l.quantity }] : [];
});

// Same item in both: quantities add up, capped like the quantity picker.
function mergeCarts(a, b) {
  const out = a.map((i) => ({ ...i }));
  for (const i of b) {
    const same = out.find((x) => x.variantId === i.variantId);
    if (same) same.quantity = Math.min(MAX_QTY, same.quantity + i.quantity);
    else out.push({ ...i });
  }
  return out;
}

// Saves run one at a time in order, so the server ends with the newest copy. A save queued
// for an account that has since signed out is dropped.
let saveQueue = Promise.resolve();
function saveToAccount(path, body) {
  const userId = state.user?.id;
  if (!userId) return;
  if (!accountLoaded) return syncFailed(new Error("Your saved cart and wishlist did not load, so this change was not saved. Refresh the page."));
  saveQueue = saveQueue
    .then(() => (state.user?.id === userId ? api(path, { method: "PUT", body: body() }) : null))
    .catch((err) => syncFailed(new Error(`Not saved to your account: ${err.message}`)));
}

// Loads the cart and wishlist of whoever is signed in now. On sign-in, what the guest saved in this
// browser moves into the account and leaves the browser, so the next person here starts empty.
export async function loadSaved() {
  if (!catalogReady) return; // init() calls this again once the catalog is in
  accountLoaded = false;
  accountCart = [];
  if (!state.user) {
    state.wished = { ...readPrefs().wished };
  } else {
    state.wished = {};
    try {
      const userId = state.user.id;
      const saved = await api("auth/me/saved");
      if (state.user?.id !== userId) return; // signed out or switched while loading
      const guestCart = readStored(CART_KEY, []);
      const guestWished = Object.keys(readPrefs().wished ?? {});
      accountCart = mergeCarts(fromServerCart(saved.cart), guestCart);
      state.wished = Object.fromEntries([...saved.wishlist, ...guestWished].map((s) => [s, true]));
      accountLoaded = true;
      const puts = [];
      if (guestCart.length) puts.push(api("auth/me/cart", { method: "PUT", body: { items: toServerCart(accountCart) } }));
      if (guestWished.some((s) => !saved.wishlist.includes(s))) puts.push(api("auth/me/wishlist", { method: "PUT", body: { slugs: Object.keys(state.wished) } }));
      await Promise.all(puts); // the guest copy is removed only once the account holds it
      writeStored(CART_KEY, []);
      writePrefs({ wished: {} });
      localStorage.removeItem(LAST_DETAILS_KEY);
    } catch (err) {
      syncFailed(new Error(`Couldn't load your saved cart and wishlist: ${err.message}`));
    }
  }
  refreshCart();
  emit("wishlist");
}

// ---- orders ----------------------------------------------------------------------

// The server re-validates the cart (prices, stock, shipping) and stores the order.
export async function placeOrder(payload) {
  const order = await api("orders", { method: "POST", body: payload });
  writeCart([]); // emptied only after the server accepted the order
  refreshCart();
  return order;
}

// ---- wishlist ------------------------------------------------------------------

export function toggleWish(slug) {
  const added = !state.wished[slug];
  if (added) state.wished[slug] = true; else delete state.wished[slug];
  if (state.user) saveToAccount("auth/me/wishlist", () => ({ slugs: Object.keys(state.wished) }));
  else writePrefs({ wished: state.wished });
  emit("wishlist");
  return added;
}

export const wishCount = () => Object.keys(state.wished).filter((s) => state.bySlug[s]).length;
