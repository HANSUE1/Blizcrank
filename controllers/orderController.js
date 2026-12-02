import { randomBytes } from "node:crypto";
import { models } from "../db/index.js";

const { Product, Order, ShippingRate } = models;

const fail = (status, message) => Object.assign(new Error(message), { status });
const str = (v, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const PAYMENT_PROVIDERS = new Set(["cod", "gcash", "maya", "stripe", "paypal"]);

export const ORDER_STATUSES = ["pending", "paid", "processing", "shipped", "delivered", "cancelled", "refunded"];
export const PAYMENT_STATUSES = ["unpaid", "paid", "partially_paid", "refunded"];
export const SHIPMENT_STATUSES = ["pending", "shipped", "in_transit", "out_for_delivery", "delivered", "failed", "returned"];

export function newOrderNumber() {
  return "BZ-" + randomBytes(4).toString("hex").toUpperCase(); // e.g. BZ-7F2A9C4E
}

// Prices, shipping and VAT are recomputed here — a tampered cart cannot change them.
export function quoteOrder(items, rate) {
  const subtotalCents = items.reduce((sum, i) => sum + i.unitPriceCents * i.quantity, 0);
  const free = rate && rate.freeOverCents !== null && subtotalCents >= rate.freeOverCents;
  const shippingCents = !rate ? null : free || items.length === 0 ? 0 : rate.feeCents;
  const totalCents = subtotalCents + (shippingCents || 0);
  return {
    itemCount: items.reduce((sum, i) => sum + i.quantity, 0),
    subtotalCents,
    shippingCents: shippingCents ?? 0,
    taxCents: Math.round((totalCents * 12) / 112), // prices already include 12% VAT
    totalCents,
  };
}

function readItems(body) {
  if (!Array.isArray(body?.items) || !body.items.length) throw fail(400, "Your cart is empty.");
  const items = body.items.map((i) => {
    const variantId = String(i?.variantId ?? "");
    const quantity = Number(i?.quantity);
    if (!/^[0-9a-f]{24}$/.test(variantId)) throw fail(400, "Your cart contains an item that is no longer sold.");
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) throw fail(400, "Quantity must be between 1 and 99.");
    return { variantId, quantity };
  });
  // Merge the same variant added twice.
  return items.reduce((acc, { variantId, quantity }) => {
    const found = acc.find((i) => i.variantId === variantId);
    if (found) found.quantity = Math.min(99, found.quantity + quantity);
    else acc.push({ variantId, quantity });
    return acc;
  }, []);
}

function readShippingAddress(body, email) {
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
  const products = await Product.find({ "variants._id": { $in: requested.map((i) => i.variantId) } });
  const items = [];
  const byProduct = new Map();  for (const { variantId, quantity } of requested) {
    const product = products.find((p) => p.variants.some((v) => String(v._id) === variantId));
    const variant = product?.variants.find((v) => String(v._id) === variantId);
    if (!variant) throw fail(400, "Your cart contains an item that is no longer sold.");
    if (variant.stock < quantity) {
      throw fail(409, `Only ${variant.stock} left of ${product.name} (${variant.name}).`);
    }
    items.push({
      productId: product._id,
      productSlug: product.slug,
      productName: product.name,
      variantId: variant._id,
      variantName: variant.name,
      sku: variant.sku,
      quantity,
      unitPriceCents: variant.priceCents,
      lineTotalCents: variant.priceCents * quantity,
    });
    byProduct.set(String(product._id), product);
  }
  return { items, byProduct };
}

async function decrementStock(byProduct, items) {
  for (const product of byProduct.values()) {
    for (const item of items.filter((i) => String(i.productId) === String(product._id))) {
      const variant = product.variants.find((v) => String(v._id) === String(item.variantId));
      variant.stock -= item.quantity;
      variant.inStock = variant.stock > 0;
    }
    product.stock = product.variants.reduce((sum, v) => sum + v.stock, 0);
    product.inStock = product.stock > 0;
    await product.save();
  }
}

async function restoreStock(order) {
  const products = await Product.find({ _id: { $in: order.items.map((i) => i.productId) } });
  for (const product of products) {
    for (const item of order.items.filter((i) => String(i.productId) === String(product._id))) {
      const variant = product.variants.find((v) => String(v._id) === String(item.variantId));
      if (!variant) continue;
      variant.stock += item.quantity;
      variant.inStock = variant.stock > 0;
    }
    product.stock = product.variants.reduce((sum, v) => sum + v.stock, 0);
    product.inStock = product.stock > 0;
    await product.save();
  }
}

// ---- checkout (guests allowed) --------------------------------------------------

export async function createOrder(req, res) {
  const requested = readItems(req.body);
  const email = str(req.body?.email).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail(400, "Enter a valid email address.");
  const provider = str(req.body?.paymentProvider, 20);
  if (!PAYMENT_PROVIDERS.has(provider)) throw fail(400, "Choose a payment method.");
  const shippingAddress = readShippingAddress(req.body, email);

  const rate = await ShippingRate.findOne({ region: shippingAddress.region });
  if (!rate) throw fail(400, "We do not ship to that region.");

  const { items, byProduct } = await loadOrderItems(requested);
  const quote = quoteOrder(items, rate);

  let order;
  for (let tries = 0; !order; tries++) {
    try {
      order = await Order.create({
        orderNumber: newOrderNumber(),
        userId: req.user?._id ?? null,
        email,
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
      throw err;
    }
  }
  await decrementStock(byProduct, items);
  res.status(201).json(order);
}

// ---- customers: their own orders ------------------------------------------------

export async function myOrders(req, res) {
  const orders = await Order.find({ userId: req.user._id }).sort({ placedAt: -1 }).lean();
  res.json(orders);
}

export async function lookupOrder(req, res) {
  const orderNumber = str(req.query.orderNumber, 40).toUpperCase();
  const email = str(req.query.email).toLowerCase();
  const order = await Order.findOne({ orderNumber, email }).lean();
  if (!order) throw fail(404, "No order matches that order number and email.");
  res.json(order);
}

async function findOrder(id) {
  const order = /^[0-9a-f]{24}$/.test(id) ? await Order.findById(id) : await Order.findOne({ orderNumber: id.toUpperCase() });
  if (!order) throw fail(404, "Order not found.");
  return order;
}

export async function getOrder(req, res) {
  const order = await findOrder(req.params.id);
  const owns = order.userId && String(order.userId) === String(req.user?._id);
  if (!owns && req.user?.role !== "admin") throw fail(403, "That order is not yours.");
  res.json(order);
}

// ---- admin -----------------------------------------------------------------------

export async function listOrders(req, res) {
  const filter = {};
  if (str(req.query.status, 30)) filter.status = str(req.query.status, 30);
  const orders = await Order.find(filter).sort({ placedAt: -1 }).limit(200).lean();
  res.json(orders);
}

const inSet = (set, v) => set.includes(v) ? v : undefined;

export async function updateOrder(req, res) {
  const order = await findOrder(req.params.id);
  const body = req.body ?? {};

  const nextStatus = inSet(ORDER_STATUSES, str(body.status, 20));
  const nextPayment = inSet(PAYMENT_STATUSES, str(body.paymentStatus, 20));
  if (body.status !== undefined && !nextStatus) throw fail(400, "Unknown order status.");
  if (body.paymentStatus !== undefined && !nextPayment) throw fail(400, "Unknown payment status.");

  // Cancelling or refunding puts reserved stock back; un-cancelling does not re-take it.
  const wasOpen = !["cancelled", "refunded"].includes(order.status);
  const nowClosed = ["cancelled", "refunded"].includes(nextStatus ?? order.status);
  if (wasOpen && nowClosed) await restoreStock(order);

  if (nextStatus) order.status = nextStatus;
  if (nextPayment) order.paymentStatus = nextPayment;

  const payment = order.payments[0];
  if (payment && nextPayment) {
    payment.status = nextPayment === "paid" ? "paid" : nextPayment === "refunded" ? "refunded" : "pending";
    payment.paidAt = nextPayment === "paid" ? (payment.paidAt ?? new Date()) : null;
  }

  const carrier = body.carrier !== undefined ? str(body.carrier, 80) : undefined;
  const trackingNumber = body.trackingNumber !== undefined ? str(body.trackingNumber, 80) : undefined;
  const shipmentStatus = inSet(SHIPMENT_STATUSES, str(body.shipmentStatus, 20));
  if (carrier !== undefined || trackingNumber !== undefined || body.shipmentStatus !== undefined) {
    if (body.shipmentStatus !== undefined && !shipmentStatus) throw fail(400, "Unknown shipment status.");
    let shipment = order.shipments[order.shipments.length - 1];
    if (!shipment) {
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
  await order.save();
  res.json(order);
}

export async function deleteOrder(req, res) {
  const order = await findOrder(req.params.id);
  if (!["cancelled", "refunded"].includes(order.status) && order.status !== "delivered") {
    await restoreStock(order); // a live order still holds stock
  }
  await order.deleteOne();
  res.status(204).end();
}
