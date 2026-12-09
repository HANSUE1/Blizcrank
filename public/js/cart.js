// Cart drawer: items, shipping estimate, checkout form, confirmation.

import { esc, money, showToast, openDialog, setupDialog, dialogHead, closeIcon, renderInto, busyLabel } from "./util.js";
import { state, on, refreshCart, setRegion, setQty, removeItem, addToCart, placeOrder, loadCatalog, setUser, api, readStored, writeStored, MAX_QTY, LAST_DETAILS_KEY } from "./store.js";
import { art, CART_ICON } from "./art.js";
import { showOrder } from "./account.js";

const dlg = document.getElementById("cart-drawer");
setupDialog(dlg);

let view = "cart";        // cart | checkout | done
let placedOrder = null;

// A guest's last order details, so they can fill the form again with one tap.
// Signed-in shoppers use their saved addresses instead.
const readLastDetails = () => readStored(LAST_DETAILS_KEY, null);
const ADDRESS_INPUTS = ["recipientName", "phone", "line1", "barangay", "city", "province", "postalCode"];

const PAYMENT_METHODS = [
  ["cod", "Cash on delivery", "Pay the rider when your order arrives"],
  ["gcash", "GCash", "Scan the QR code shown after you order"],
];

export const paymentLabel = (provider) => PAYMENT_METHODS.find(([id]) => id === provider)?.[1] ?? "-";

const hasProblems = (cart) => cart.items.some((i) => !i.inStock);

const defaultAddress = () => state.user?.addresses?.find((a) => a.isDefault) || state.user?.addresses?.[0] || null;

function regionSelect(id) {
  return `<select id="${id}" name="region" required>
    <option value="">Select region…</option>
    ${state.rates.map((r) => `<option value="${esc(r.region)}"${r.region === state.region ? " selected" : ""}>${esc(r.region)}</option>`).join("")}
  </select>`;
}

function summaryHTML(c) {
  const ship = c.shipping;
  const shipText = c.shippingCents === null ? '<span class="muted">Select region</span>'
    : c.shippingCents === 0 ? '<span class="free">Free</span>' : money(c.shippingCents);
  const gap = ship?.freeOverCents && c.shippingCents > 0 ? ship.freeOverCents - c.subtotalCents : 0;
  // How close the cart is to free shipping, as a bar; the sentence beside it says the same in words.
  const pct = ship?.freeOverCents && c.items.length ? Math.min(100, Math.floor((c.subtotalCents / ship.freeOverCents) * 100)) : null;
  const meter = pct === null ? "" : `<div class="ship-meter" role="progressbar" aria-label="Progress to free shipping" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></div>`;
  return `
    <dl class="summary">
      <div><dt>Subtotal</dt><dd>${money(c.subtotalCents)}</dd></div>
      <div><dt>Shipping${ship ? ` <span class="muted small">· ${ship.etaDays[0]}–${ship.etaDays[1]} days</span>` : ""}</dt><dd>${shipText}</dd></div>
      <div class="total"><dt>Total</dt><dd>${money(c.totalCents)}</dd></div>
    </dl>
    <p class="muted small vat-note">Includes ${money(c.taxCents)} VAT</p>
    ${!meter ? "" : `<div class="ship-hint"><p>${gap > 0 ? `Add ${money(gap)} more for free shipping to ${esc(ship.region)}` : `Free shipping to ${esc(ship.region)} unlocked`}</p>${meter}</div>`}`;
}

function lineIssue(i) {
  if (!i.available) return "No longer available, please remove";
  if (i.inStock) return "";
  return i.stock > 0 ? `Only ${i.stock} left, lower the quantity` : "Sold out, please remove";
}

function lineHTML(i) {
  const name = esc(i.productName);
  const issue = lineIssue(i);
  return `
    <li class="line" data-item="${esc(i.variantId)}">
      <div class="line-art" style="background:${i.imageUrl ? "#fff" : esc(i.card.bg || "#141c30")}">${i.imageUrl ? `<img src="${esc(i.imageUrl)}" alt="" />` : art(i.card.art, esc(i.card.color))}</div>
      <div class="line-info">
        <p class="line-name">${name}</p>
        ${i.variantName !== "Standard" ? `<p class="muted small">${esc(i.variantName)}</p>` : ""}
        ${issue ? `<p class="line-issue">${issue}</p>` : ""}
        <div class="line-row">
          <div class="qty qty-sm" role="group" aria-label="Quantity for ${name}">
            <button type="button" data-cart="dec" aria-label="Decrease quantity">−</button>
            <output>${i.quantity}</output>
            <button type="button" data-cart="inc" aria-label="Increase quantity" ${i.quantity >= Math.min(MAX_QTY, i.stock) ? "disabled" : ""}>+</button>
          </div>
          <span class="line-price">${money(i.lineTotalCents)}</span>
        </div>
      </div>
      <button class="icon-btn line-remove" type="button" data-cart="remove" aria-label="Remove ${name}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M5 7h14M10 11v6M14 11v6M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12M9 7V4h6v3"/></svg></button>
    </li>`;
}

function cartView() {
  const c = state.cart;
  if (!c.items.length) {
    return dialogHead("Your cart") + `
      <div class="drawer-empty">
        ${CART_ICON}
        <p class="empty-title">Your cart is empty</p>
        <p class="muted">Find something good in the shop.</p>
        <button class="btn btn-gold" type="button" data-close>Start shopping</button>
      </div>`;
  }
  const problems = hasProblems(c);
  return dialogHead(`Your cart <span class="muted">(${c.itemCount})</span>`) + `
    <ul class="lines">${c.items.map(lineHTML).join("")}</ul>
    <div class="drawer-foot">
      <label class="field field-inline"><span>Ship to</span>${regionSelect("cart-region")}</label>
      ${summaryHTML(c)}
      <button class="btn btn-gold btn-block" type="button" data-cart="checkout" ${problems ? "disabled" : ""}>
        Checkout · ${money(c.totalCents)}</button>
      ${problems ? '<p class="line-issue center">Fix the items above to continue.</p>' : ""}
    </div>`;
}

// One-tap fills for the checkout form: saved addresses, the profile's mobile
// number and the details used on the last order (signed in or not).
function prefillHTML() {
  const chips = [];
  for (const a of state.user?.addresses ?? []) {
    chips.push(`<button type="button" class="chip" data-fill="address:${esc(a._id)}">${esc(a.label || "Home")} · ${esc(a.city || a.line1)}</button>`);
  }
  if (state.user?.phone) chips.push(`<button type="button" class="chip" data-fill="phone">My mobile number</button>`);
  const last = state.user ? null : readLastDetails();
  if (last?.address?.line1) chips.push(`<button type="button" class="chip" data-fill="last">My last order details</button>`);
  if (!chips.length) return "";
  return `
      <div class="prefill"><span class="field-label">Prefill</span><div class="chips">${chips.join("")}</div></div>`;
}

function applyPrefill(kind) {
  const form = dlg.querySelector("#checkout-form");
  if (!form) return;
  const set = (name, value) => { if (value != null && form.elements[name]) form.elements[name].value = value; };
  if (kind === "phone") {
    set("phone", state.user?.phone);
    showToast("Mobile number filled from your profile");
    return;
  }
  let address = null;
  if (kind.startsWith("address:")) address = state.user?.addresses?.find((a) => a._id === kind.slice("address:".length));
  if (kind === "last") address = readLastDetails()?.address;
  if (!address) return;
  for (const key of ADDRESS_INPUTS) set(key, address[key]);
  if (kind === "last") set("email", readLastDetails()?.email);
  if (address.region && state.region !== address.region) setRegion(address.region); // also updates the shipping cost
  set("region", address.region);
  showToast(kind === "last" ? "Filled with your last order details" : `Filled with “${address.label || "Home"}”`);
}

let checkoutFor = null; // the account the checkout form was filled for

function checkoutView() {
  const c = state.cart;
  checkoutFor = state.user?.id ?? null;
  const addr = defaultAddress();
  const who = addr?.recipientName || [state.user?.firstName, state.user?.lastName].filter(Boolean).join(" ") || "";
  const v = (key) => esc(addr?.[key] || "");
  const pay = PAYMENT_METHODS.map(([value, label, note], i) => `
    <label class="pay-option">
      <input type="radio" name="paymentProvider" value="${value}" ${i === 0 ? "checked" : ""} />
      <span><strong>${label}</strong>${note ? `<small>${note}</small>` : ""}</span>
    </label>`).join("");
  return `
    <header class="dlg-head">
      <button class="link-btn" type="button" data-cart="back">← Back to cart</button>
      <button class="icon-btn" type="button" data-close aria-label="Close">${closeIcon}</button>
    </header>
    <form class="checkout" id="checkout-form">
      <h2 class="dlg-title">Checkout</h2>
      <p class="muted small">${state.user ? `Signed in as <strong>${esc(state.user.email)}</strong>.`
        : `Checking out as a guest. <button class="link-btn" type="button" data-link="#account">Sign in</button> to use your saved addresses.`}
        Demo store: GCash shows a mock QR, no real payment is processed.</p>
      <fieldset>
        <legend class="field-label">Contact</legend>
        <label class="field"><span>Email (to track your order)</span><input name="email" type="email" autocomplete="email" required maxlength="254" placeholder="you@email.com" value="${esc(state.user?.email || "")}" /></label>
      </fieldset>
      <fieldset>
        <legend class="field-label">Shipping address</legend>
        ${prefillHTML()}
        <div class="field-row">
          <label class="field"><span>Full name</span><input name="recipientName" autocomplete="name" required maxlength="120" value="${esc(who)}" /></label>
          <label class="field"><span>Mobile number</span><input name="phone" type="tel" autocomplete="tel" required maxlength="30" placeholder="09XX XXX XXXX" value="${v("phone")}" /></label>
        </div>
        <label class="field"><span>House no., street, building</span><input name="line1" autocomplete="address-line1" required maxlength="200" value="${v("line1")}" /></label>
        <div class="field-row">
          <label class="field"><span>Barangay (optional)</span><input name="barangay" maxlength="120" value="${v("barangay")}" /></label>
          <label class="field"><span>City / municipality</span><input name="city" autocomplete="address-level2" required maxlength="120" value="${v("city")}" /></label>
        </div>
        <div class="field-row">
          <label class="field"><span>Province</span><input name="province" autocomplete="address-level1" required maxlength="120" value="${v("province")}" /></label>
          <label class="field"><span>Postal code</span><input name="postalCode" autocomplete="postal-code" required maxlength="12" inputmode="numeric" value="${v("postalCode")}" /></label>
        </div>
        <label class="field"><span>Region (for shipping)</span>${regionSelect("checkout-region")}</label>
        ${state.user ? `
        <div class="save-address">
          <label class="check-option"><input type="checkbox" name="saveAddress" /> <span>Save this address to my account</span></label>
          <label class="field"><span>Label (optional)</span><input name="addressLabel" maxlength="50" placeholder="Home" /></label>
        </div>` : ""}
      </fieldset>
      <fieldset>
        <legend class="field-label">Payment</legend>
        <div class="pay-options">${pay}</div>
      </fieldset>
      <label class="field"><span>Order notes (optional)</span><textarea name="notes" rows="2" maxlength="500"></textarea></label>
      <div data-summary>${summaryHTML(c)}</div>
      <button class="btn btn-gold btn-block" type="submit">Place order · ${money(c.totalCents)}</button>
    </form>`;
}

// A decorative, non-scannable QR-style tile seeded by the order number, so each
// demo GCash payment gets a stable, unique-looking code. No real payment API.
function gcashQrSVG(seed) {
  const N = 21;
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  const next = () => {
    h ^= h << 13; h >>>= 0;
    h ^= h >>> 17;
    h ^= h << 5; h >>>= 0;
    return h / 0xffffffff;
  };
  const inFinder = (r, c) =>
    (r < 7 && c < 7) || (r < 7 && c >= N - 7) || (r >= N - 7 && c < 7);
  const cells = [];
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      if (inFinder(r, c)) continue;
      if (next() < 0.5) cells.push(`<rect x="${c}" y="${r}" width="1" height="1"/>`);
    }
  }
  const finder = (x, y) =>
    `<rect x="${x}" y="${y}" width="7" height="7"/><rect x="${x + 1}" y="${y + 1}" width="5" height="5" fill="#fff"/><rect x="${x + 2}" y="${y + 2}" width="3" height="3"/>`;
  return `<svg class="gcash-qr" viewBox="0 0 ${N} ${N}" shape-rendering="crispEdges" role="img" aria-label="Mock GCash QR code for order ${esc(seed)}">
    <rect width="${N}" height="${N}" fill="#fff"/>
    <g fill="#022d62">${cells.join("")}${finder(0, 0)}${finder(N - 7, 0)}${finder(0, N - 7)}</g>
  </svg>`;
}

// The GCash code and amount for an order still waiting for payment; shown after checkout and again when tracking it.
export function gcashPayHTML(o) {
  if (o.payments?.[0]?.provider !== "gcash" || o.paymentStatus !== "unpaid" || ["cancelled", "refunded"].includes(o.status)) return "";
  return `
      <div class="gcash-pay">
        <p class="gcash-pay-title">Pay with GCash</p>
        <p class="muted small">Scan this code in the GCash app. You can find it again any time under Track an order. (Demo store — the QR is a mock, no real payment is processed.)</p>
        ${gcashQrSVG(o.orderNumber + ":" + o.totalCents)}
        <p class="gcash-amount">Amount due · <strong>${money(o.totalCents)}</strong></p>
        <p class="muted small">Order number <strong>${esc(o.orderNumber)}</strong> is the payment reference.</p>
      </div>`;
}

function doneView() {
  const o = placedOrder;
  const payNote = o.payments[0].provider === "cod"
    ? "Pay the rider in cash when your order arrives."
    : "";
  return dialogHead("Order placed") + `
    <div class="done">
      <div class="done-check" aria-hidden="true"><svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg></div>
      <p class="done-title">Thank you for your order!</p>
      <p class="muted">Order number</p>
      <p class="order-no">${esc(o.orderNumber)}</p>
      <dl class="summary">
        <div><dt>Items</dt><dd>${o.items.reduce((s, i) => s + i.quantity, 0)}</dd></div>
        <div><dt>Ship to</dt><dd>${esc(o.shippingAddress.city)}, ${esc(o.shippingAddress.region)}</dd></div>
        <div class="total"><dt>Total</dt><dd>${money(o.totalCents)}</dd></div>
      </dl>
      ${gcashPayHTML(o)}
      ${payNote ? `<p class="muted small">${payNote}</p>` : ""}
      <p class="muted small">${state.user ? "It is saved under Order history in your account." : "Track an order, at the bottom of every page, finds it again with this number and your email."}</p>
      <button class="btn btn-gold btn-block" type="button" data-cart="track">Track this order</button>
      <button class="btn btn-ghost btn-block" type="button" data-close>Continue shopping</button>
    </div>`;
}

function render() {
  if (!dlg.open) return;
  renderInto(dlg, view === "done" ? doneView() : view === "checkout" ? checkoutView() : cartView());
}

function show(next) {
  view = next;
  render();
  dlg.scrollTop = 0;
  dlg.querySelector("button").focus(); // the control that had focus is gone
}

export function openCart() {
  openDialog(dlg);
  refreshCart();
  show("cart");
}

dlg.addEventListener("click", (e) => {
  const fill = e.target.closest("[data-fill]")?.dataset.fill;
  if (fill) { applyPrefill(fill); return; }
  const act = e.target.closest("[data-cart]")?.dataset.cart;
  if (!act) return;
  const id = e.target.closest("[data-item]")?.dataset.item;
  const item = state.cart.items.find((i) => String(i.variantId) === id);
  if (!item && ["inc", "dec", "remove"].includes(act)) return render(); // clicked a line that already changed
  try {
    if (act === "inc") setQty(item.variantId, item.quantity + 1);
    else if (act === "remove" || (act === "dec" && item.quantity === 1)) {
      removeItem(item.variantId);
      const undo = () => { try { addToCart(item.variantId, item.quantity); } catch (err) { showToast(esc(err.message)); } };
      showToast(`Removed ${esc(item.productName)}`, item.available ? undo : null);
    }
    else if (act === "dec") setQty(item.variantId, item.quantity - 1);
    else if (act === "checkout") {
      // The form starts on the saved address, so the shipping fee and total must use its region too.
      const region = defaultAddress()?.region;
      if (region && region !== state.region && state.rates.some((r) => r.region === region)) setRegion(region);
      show("checkout");
    }
    else if (act === "back") show("cart");
    else if (act === "track") showOrder(placedOrder);
  } catch (err) { showToast(esc(err.message)); }
});

dlg.addEventListener("change", (e) => {
  if (e.target.name === "region") setRegion(e.target.value);
});

function buildPayload(f) {
  return {
    items: state.cart.items.filter((i) => i.available).map(({ oid, quantity }) => ({ variantId: oid, quantity })),
    email: f.email.trim(),
    region: f.region,
    paymentProvider: f.paymentProvider,
    notes: (f.notes || "").trim(),
    shippingAddress: {
      recipientName: f.recipientName, phone: f.phone, line1: f.line1, barangay: f.barangay,
      city: f.city, province: f.province, region: f.region, postalCode: f.postalCode,
    },
  };
}

dlg.addEventListener("submit", async (e) => {
  if (e.target.id !== "checkout-form") return;
  e.preventDefault();
  const form = e.target;
  const submit = form.querySelector('[type="submit"]');
  const fields = Object.fromEntries(new FormData(form));
  if (submit.disabled) return; // a second Enter while the order is being placed
  let restore = () => {};
  try {
    setRegion(fields.region); // also re-reads the cart, which another tab may have changed
    if (!state.cart.items.length || hasProblems(state.cart)) {
      show("cart");
      showToast("Your cart changed. Please check it before ordering.");
      return;
    }
    submit.disabled = true;
    restore = busyLabel(submit, "Placing order…");
    const payload = buildPayload(fields);
    placedOrder = await placeOrder(payload);
    // Remember the contact details for the next order, and file the address away
    // when asked. Neither should stop an order that already went through.
    if (!state.user) writeStored(LAST_DETAILS_KEY, { email: payload.email, address: { ...payload.shippingAddress }, orderNumber: placedOrder.orderNumber });
    if (state.user && fields.saveAddress) {
      api("auth/me/addresses", { method: "POST", body: { ...payload.shippingAddress, label: fields.addressLabel || "" } })
        .then(setUser)
        .catch((err) => showToast(`Address not saved: ${esc(err.message)}`));
    }
    show("done");
    loadCatalog().catch(() => {}); // stock and prices changed on the server
  } catch (err) {
    showToast(esc(err.message));
    if (err.status === 409) loadCatalog().catch(() => {}); // sold out meanwhile: show the real stock on the next submit
  } finally {
    restore();
    submit.disabled = false;
  }
});

// Signing in (or out) from the checkout redraws the form with that account's details and addresses.
on("user", () => { if (view === "checkout" && (state.user?.id ?? null) !== checkoutFor) render(); });

// Re-render on cart changes, but never wipe a half-filled checkout form.
on("cart", () => {
  if (view !== "checkout") return render();
  const form = dlg.querySelector("#checkout-form");
  if (!dlg.open || !form) return;
  form.querySelector("[data-summary]").innerHTML = summaryHTML(state.cart);
  form.querySelector('[type="submit"]').textContent = `Place order · ${money(state.cart.totalCents)}`;
});
