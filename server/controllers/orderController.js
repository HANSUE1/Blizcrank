import { randomBytes } from "node:crypto";
import { models } from "../db/index.js";
import { fail, str, isObjectId, readLines } from "./input.js";
import { sendOrderConfirmation } from "../mail.js";
import { orderTotals } from "../../public/js/pricing.js";

const { Product, Order, ShippingRate, Category } = models;
// The allowed values come from the Order model, so the checks here and the schema never disagree.
const enumOf = (schema, path) => schema.path(path).enumValues;
const PAYMENT_PROVIDERS = enumOf(Order.schema.path("payments").schema, "provider");
const ORDER_STATUSES = enumOf(Order.schema, "status");
const PAYMENT_STATUSES = enumOf(Order.schema, "paymentStatus");
const SHIPMENT_STATUSES = enumOf(Order.schema.path("shipments").schema, "status");

export function newOrderNumber() {
  return "BZ-" + randomBytes(4).toString("hex").toUpperCase(); // e.g. BZ-7F2A9C4E
}

// Prices, shipping and VAT are recomputed here — a tampered cart cannot change them.
// The rules are the storefront's own (public/js/pricing.js), so the cart's estimate and the order always agree.
export function quoteOrder(items, rate) {
  const subtotalCents = items.reduce((sum, i) => sum + i.unitPriceCents * i.quantity, 0);
  const { shippingCents, taxCents, totalCents } = orderTotals(subtotalCents, items.length, rate);
  return {
    itemCount: items.reduce((sum, i) => sum + i.quantity, 0),
    subtotalCents,
    shippingCents: shippingCents ?? 0,
    taxCents,
    totalCents,
  };
}

function readItems(body) {
  if (!Array.isArray(body?.items) || !body.items.length) throw fail(400, "Your cart is empty.");
  return readLines(body.items, { strict: true });
}

function readShippingAddress(body) {
  const a = body?.shippingAddress;
  const address = {
    recipientName: str(a?.recipientName, 120),
    phone: str(a?.phone, 30),
    line1: str(a?.line1, 200),
    barangay: str(a?.barangay, 120),
    city: str(a?.city, 120),
    province: str(a?.province, 120),
    postalCode: str(a?.postalCode, 12),
    region: str(a?.region ?? body?.region, 100),
  };
  if (!address.recipientName || !address.phone || !address.line1 || !address.city || !address.province || !address.postalCode) {
    throw fail(400, "Fill in the recipient name, phone, street, city, province and postal code.");
  }
  if (!address.region) throw fail(400, "Choose a shipping region.");
  return address;
}

async function loadOrderItems(requested) {
  const products = await Product.find({ "variants._id": { $in: requested.map((i) => i.variantId) }, isActive: { $ne: false } }).lean();
  return requested.map(({ variantId, quantity }) => {
    const product = products.find((p) => p.variants.some((v) => String(v._id) === variantId));
    const variant = product?.variants.find((v) => String(v._id) === variantId);
    if (!variant) throw fail(400, "Your cart contains an item that is no longer sold.");
    if (variant.stock < quantity) {
      throw fail(409, `Only ${variant.stock} left of ${product.name} (${variant.name}).`);
    }
    return {
      productId: product._id,
      productSlug: product.slug,
      productName: product.name,
      variantId: variant._id,
      variantName: variant.name,
      sku: variant.sku,
      quantity,
      unitPriceCents: variant.priceCents,
      lineTotalCents: variant.priceCents * quantity,
    };
  });
}

// ---- stock ---------------------------------------------------------------------
// Each line is taken with one conditional $inc, so two shoppers racing for the last
// unit cannot both get it, and a concurrent admin edit is never overwritten.

// Recomputes the stored totals (variant and product inStock, product stock) from the variant stock.
function syncStockTotals(items) {
  const ids = [...new Set(items.map((i) => String(i.productId)))];
  return Product.updateMany({ _id: { $in: ids } }, [
    { $set: { variants: { $map: { input: "$variants", as: "v", in: { $mergeObjects: ["$$v", { inStock: { $gt: ["$$v.stock", 0] } }] } } } } },
    { $set: { stock: { $sum: "$variants.stock" } } },
    { $set: { inStock: { $gt: ["$stock", 0] } } },
  ], { updatePipeline: true });
}

async function releaseStock(items) {
  for (const i of items) {
    await Product.updateOne({ _id: i.productId, "variants._id": i.variantId }, { $inc: { "variants.$.stock": i.quantity } });
  }
  await syncStockTotals(items);
}

// Takes stock for every line or for none: when one line cannot be filled, the lines already taken go back.
async function reserveStock(items) {
  const taken = [];
  for (const i of items) {
    const { modifiedCount } = await Product.updateOne(
      { _id: i.productId, variants: { $elemMatch: { _id: i.variantId, stock: { $gte: i.quantity } } } },
      { $inc: { "variants.$.stock": -i.quantity } },
    );
    if (!modifiedCount) {
      await releaseStock(taken);
      throw fail(409, `Not enough stock left of ${i.productName} (${i.variantName}).`);
    }
    taken.push(i);
  }
  await syncStockTotals(items);
}

const CLOSED = ["cancelled", "refunded"];
const IN_WAREHOUSE = ["pending", "paid", "processing"]; // stock reserved, goods not yet sent

// ---- checkout (signed-in customers only) ----------------------------------------

export async function createOrder(req, res) {
  const requested = readItems(req.body);
  const provider = str(req.body?.paymentProvider, 20);
  if (!PAYMENT_PROVIDERS.includes(provider)) throw fail(400, "Choose a payment method.");
  const shippingAddress = readShippingAddress(req.body);

  const rate = await ShippingRate.findOne({ region: shippingAddress.region, isActive: { $ne: false } });
  if (!rate) throw fail(400, "We do not ship to that region.");

  const items = await loadOrderItems(requested);
  const quote = quoteOrder(items, rate);

  await reserveStock(items);
  let order;
  for (let tries = 0; !order; tries++) {
    try {
      order = await Order.create({
        orderNumber: newOrderNumber(),
        userId: req.user._id,
        email: req.user.email,
        status: "pending",
        paymentStatus: "unpaid",
        items,
        shippingAddress,
        region: rate.region,
        itemCount: quote.itemCount,
        subtotalCents: quote.subtotalCents,
        shippingCents: quote.shippingCents,
        taxCents: quote.taxCents,
        totalCents: quote.totalCents,
        notes: str(req.body?.notes, 500),
        payments: [{ provider, amountCents: quote.totalCents, status: "pending" }],
        shipments: [],
      });
    } catch (err) {
      if (err.code === 11000 && tries < 3) continue; // order number collision: try another
      await releaseStock(items);
      throw err;
    }
  }
  // Not awaited: the shopper does not wait on the mail server. The link goes to STORE_URL, else the store they ordered from.
  const storeUrl = (process.env.STORE_URL || `${req.protocol}://${req.get("host")}`).replace(/\/+$/, "");
  sendOrderConfirmation(order, { storeUrl });
  res.status(201).json(order);
}

// ---- customers: their own orders ------------------------------------------------

export async function myOrders(req, res) {
  const orders = await Order.find({ userId: req.user._id }).sort({ placedAt: -1 }).lean();
  res.json(orders);
}

async function findOrder(id) {
  const order = isObjectId(id) ? await Order.findById(id) : await Order.findOne({ orderNumber: id.toUpperCase() });
  if (!order) throw fail(404, "Order not found.");
  return order;
}

export async function getOrder(req, res) {
  const order = await findOrder(req.params.id);
  const owns = order.userId && String(order.userId) === String(req.user?._id);
  // Someone else's order answers like a missing one, so order numbers cannot be probed.
  if (!owns && req.user?.role !== "admin") throw fail(404, "Order not found.");
  res.json(order);
}

// ---- admin -----------------------------------------------------------------------

export async function listOrders(req, res) {
  const filter = {};
  if (str(req.query.status, 30)) filter.status = str(req.query.status, 30);
  const orders = await Order.find(filter).sort({ placedAt: -1 }).limit(200).lean();
  res.json(orders);
}

// ---- figures for the admin overview ---------------------------------------------------

const DAY = 86_400_000;
// shortcut: Manila keeps no daylight saving, so a fixed UTC+8 offset gives its calendar days exactly; use Intl time zones if the shop ever reports for another zone.
const MANILA = 8 * 3_600_000;
const dayOf = (ms) => new Date(ms + MANILA).toISOString().slice(0, 10); // the Manila date, e.g. "2026-12-10"
export const STATS_RANGES = { 7: 1, 30: 1, 84: 7 }; // days shown -> days per column (12 weeks read as 12 weekly columns)
const OPEN = ["pending", "paid", "processing"];

// Takings, orders and units for the last 7, 30 or 84 days (Manila days, today included) and the same span before it.
// Cancelled and refunded orders count for nothing. "Collected" is an order marked paid; part-paid orders record no
// part amount, so they count as still to collect.
export async function orderStats(req, res) {
  const days = Number(req.query.days) in STATS_RANGES ? Number(req.query.days) : 30;
  const step = STATS_RANGES[days];
  const end = Math.floor((Date.now() + MANILA) / DAY) * DAY - MANILA + DAY; // midnight after today, Manila time
  const start = end - days * DAY;
  const prevStart = start - days * DAY;

  // shortcut: reads the two windows' orders into memory; move to an aggregation pipeline past ~50k orders per window.
  const [orders, toFulfil] = await Promise.all([
    Order.find(
      { placedAt: { $gte: new Date(prevStart), $lt: new Date(end) }, status: { $nin: CLOSED }, paymentStatus: { $ne: "refunded" } },
      { placedAt: 1, totalCents: 1, paymentStatus: 1, "items.productId": 1, "items.quantity": 1, "items.lineTotalCents": 1 },
    ).lean(),
    Order.countDocuments({ status: { $in: OPEN } }),
  ]);

  const blank = () => ({ revenueCents: 0, orders: 0, units: 0 });
  const totals = blank();
  const previous = blank();
  const columns = Array.from({ length: days / step }, (_, i) => ({
    from: dayOf(start + i * step * DAY), to: dayOf(start + ((i + 1) * step - 1) * DAY), collectedCents: 0, toCollectCents: 0,
  }));
  const byProduct = new Map(); // productId -> { units, revenueCents }

  for (const o of orders) {
    const t = o.placedAt.getTime();
    const units = o.items.reduce((n, i) => n + i.quantity, 0);
    const sum = t >= start ? totals : previous;
    sum.revenueCents += o.totalCents;
    sum.orders += 1;
    sum.units += units;
    if (t < start) continue;
    const col = columns[Math.floor((t - start) / (step * DAY))];
    col[o.paymentStatus === "paid" ? "collectedCents" : "toCollectCents"] += o.totalCents;
    for (const i of o.items) {
      const p = byProduct.get(String(i.productId)) ?? { units: 0, revenueCents: 0 };
      p.units += i.quantity;
      p.revenueCents += i.lineTotalCents;
      byProduct.set(String(i.productId), p);
    }
  }

  // Units by the category each product sits in today; a product since deleted is grouped on its own.
  const products = await Product.find({ _id: { $in: [...byProduct.keys()] } }, { categorySlug: 1 }).lean();
  const slugOf = new Map(products.map((p) => [String(p._id), p.categorySlug || null]));
  const names = new Map((await Category.find({ slug: { $in: [...new Set(slugOf.values())] } }, { slug: 1, name: 1 }).lean())
    .map((c) => [c.slug, c.name]));
  const byCategory = new Map();
  for (const [id, p] of byProduct) {
    const slug = slugOf.get(id);
    const name = slug ? (names.get(slug) ?? "Uncategorised") : slugOf.has(id) ? "Uncategorised" : "Removed from the store";
    const c = byCategory.get(name) ?? { name, units: 0, revenueCents: 0 };
    c.units += p.units;
    c.revenueCents += p.revenueCents;
    byCategory.set(name, c);
  }
  const categories = [...byCategory.values()].sort((a, b) => b.units - a.units || b.revenueCents - a.revenueCents);

  res.json({ days, step, from: dayOf(start), to: dayOf(end - DAY), totals, previous, columns, categories, toFulfil });
}

const inSet = (set, v) => set.includes(v) ? v : undefined;

export async function updateOrder(req, res) {
  const order = await findOrder(req.params.id);
  const body = req.body ?? {};

  const nextStatus = inSet(ORDER_STATUSES, str(body.status, 20));
  const nextPayment = inSet(PAYMENT_STATUSES, str(body.paymentStatus, 20));
  if (body.status !== undefined && !nextStatus) throw fail(400, "Unknown order status.");
  if (body.paymentStatus !== undefined && !nextPayment) throw fail(400, "Unknown payment status.");
  const shipmentStatus = inSet(SHIPMENT_STATUSES, str(body.shipmentStatus, 20));
  if (body.shipmentStatus !== undefined && !shipmentStatus) throw fail(400, "Unknown shipment status.");

  // Every check is above this line: once stock moves, only a failed save may undo it.
  // Closing an order puts its stock back; reopening takes it again (409 when it has sold out since).
  const wasOpen = !CLOSED.includes(order.status);
  const willBeOpen = !CLOSED.includes(nextStatus ?? order.status);
  if (wasOpen && !willBeOpen) await releaseStock(order.items);
  if (!wasOpen && willBeOpen) await reserveStock(order.items);

  if (nextStatus) order.status = nextStatus;
  if (nextPayment) order.paymentStatus = nextPayment;

  const payment = order.payments[0];
  if (payment && nextPayment) {
    payment.status = nextPayment === "paid" ? "paid" : nextPayment === "refunded" ? "refunded" : "pending";
    payment.paidAt = nextPayment === "paid" ? (payment.paidAt ?? new Date()) : null;
  }

  const carrier = body.carrier !== undefined ? str(body.carrier, 80) : undefined;
  const trackingNumber = body.trackingNumber !== undefined ? str(body.trackingNumber, 80) : undefined;
  if (carrier !== undefined || trackingNumber !== undefined || body.shipmentStatus !== undefined) {
    const shipment = order.shipments[order.shipments.length - 1];
    const nothingToTrack = !carrier && !trackingNumber && (shipmentStatus ?? "pending") === "pending";
    if (!shipment && nothingToTrack) {
      // The admin form always sends these fields; an empty one is not a shipment.
    } else if (!shipment) {
      // Push fully formed: the pushed plain object is not the same reference as the stored subdocument.
      order.shipments.push({
        carrier: carrier ?? null,
        trackingNumber: trackingNumber ?? null,
        status: shipmentStatus ?? "pending",
        shippedAt: shipmentStatus === "shipped" ? new Date() : null,
        deliveredAt: shipmentStatus === "delivered" ? new Date() : null,
      });
    } else {
      if (carrier !== undefined) shipment.carrier = carrier || null;
      if (trackingNumber !== undefined) shipment.trackingNumber = trackingNumber || null;
      if (shipmentStatus) shipment.status = shipmentStatus;
      if (shipment.status === "shipped" && !shipment.shippedAt) shipment.shippedAt = new Date();
      if (shipment.status === "delivered" && !shipment.deliveredAt) shipment.deliveredAt = new Date();
    }
  }

  if (body.notes !== undefined) order.notes = str(body.notes, 500);
  try {
    await order.save();
  } catch (err) {
    // Undo the stock change made above, so stock and order status stay in step.
    if (wasOpen && !willBeOpen) await reserveStock(order.items).catch(() => {});
    if (!wasOpen && willBeOpen) await releaseStock(order.items);
    throw err;
  }
  res.json(order);
}

export async function deleteOrder(req, res) {
  const order = await findOrder(req.params.id);
  if (IN_WAREHOUSE.includes(order.status)) await releaseStock(order.items); // shipped goods do not come back
  await order.deleteOne();
  res.status(204).end();
}
