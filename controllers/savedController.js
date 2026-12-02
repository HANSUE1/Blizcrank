// The signed-in shopper's own cart and wishlist. Every query is scoped to req.user._id,
// so one account can never read or change another's. Guests keep theirs in the browser.

import { models } from "../db/index.js";
import { fail, str, isObjectId } from "./input.js";

const { Cart, Product, User } = models;

const MAX_LINES = 50;
const MAX_WISHES = 200;

const cartLines = (cart) =>
  (cart?.items ?? []).map((i) => ({ variantId: String(i.variantId), productSlug: i.productSlug, quantity: i.quantity }));

// READ — both lists in one round trip, for sign-in and page load.
export async function getSaved(req, res) {
  const [cart, user] = await Promise.all([
    Cart.findOne({ userId: req.user._id }).lean(),
    User.findById(req.user._id, { wishlist: 1 }).lean(),
  ]);
  res.json({ cart: cartLines(cart), wishlist: user?.wishlist ?? [] });
}

// Checks the lines and fills them in from the catalog. A variant that is no longer sold
// is dropped rather than refused, so a stale cart can still be saved.
async function readCartItems(body) {
  if (!Array.isArray(body?.items)) throw fail(400, "Send the cart as a list of items.");
  if (body.items.length > MAX_LINES) throw fail(400, `A cart holds at most ${MAX_LINES} different items.`);
  const wanted = new Map();
  for (const i of body.items) {
    const variantId = String(i?.variantId ?? "");
    const quantity = Number(i?.quantity);
    if (!isObjectId(variantId)) continue;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) throw fail(400, "Quantity must be between 1 and 99.");
    wanted.set(variantId, Math.min(99, (wanted.get(variantId) ?? 0) + quantity));
  }
  if (!wanted.size) return [];
  const products = await Product.find({ "variants._id": { $in: [...wanted.keys()] }, isActive: { $ne: false } }).lean();
  return [...wanted].flatMap(([variantId, quantity]) => {
    const product = products.find((p) => p.variants.some((v) => String(v._id) === variantId));
    const v = product?.variants.find((x) => String(x._id) === variantId);
    if (!v) return [];
    return [{
      variantId: v._id, productId: product._id, productSlug: product.slug, variantName: v.name, sku: v.sku,
      quantity, unitPriceCents: v.priceCents, lineTotalCents: v.priceCents * quantity,
    }];
  });
}

// REPLACE — the browser sends the whole cart after each change; the last write wins.
export async function putCart(req, res) {
  const items = await readCartItems(req.body);
  const totals = {
    items,
    itemCount: items.reduce((s, i) => s + i.quantity, 0),
    subtotalCents: items.reduce((s, i) => s + i.lineTotalCents, 0),
  };
  const save = () => Cart.findOneAndUpdate({ userId: req.user._id }, { $set: totals }, { upsert: true, returnDocument: "after" }).lean();
  // Two first saves can race to create the cart; the loser updates the winner's.
  const cart = await save().catch((err) => (err.code === 11000 ? save() : Promise.reject(err)));
  res.json({ cart: cartLines(cart) });
}

// REPLACE — product slugs; unknown ones are dropped.
export async function putWishlist(req, res) {
  if (!Array.isArray(req.body?.slugs)) throw fail(400, "Send the wishlist as a list of product slugs.");
  const slugs = [...new Set(req.body.slugs.map((s) => str(s, 150)).filter(Boolean))];
  if (slugs.length > MAX_WISHES) throw fail(400, `A wishlist holds at most ${MAX_WISHES} products.`);
  const known = new Set((await Product.find({ slug: { $in: slugs } }, { slug: 1 }).lean()).map((p) => p.slug));
  const wishlist = slugs.filter((s) => known.has(s));
  await User.updateOne({ _id: req.user._id }, { $set: { wishlist } });
  res.json({ wishlist });
}
