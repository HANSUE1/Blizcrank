// Account dialog: sign in / register, profile, password, addresses, order history.
// Order lookup works for guests too — orders live on the server.

import { esc, money, fmtDate, openDialog, setupDialog, dialogHead, busyLabel } from "./util.js";
import { state, setUser, logout, api, refreshSession, on, readStored, LAST_DETAILS_KEY } from "./store.js";
import { paymentLabel, gcashPayHTML } from "./cart.js";

const dlg = document.getElementById("account-dialog");
const info = document.getElementById("info-dialog");
setupDialog(dlg);
setupDialog(info);

const STATUS_LABEL = {
  pending: "Order placed", paid: "Paid", processing: "Preparing", shipped: "Shipped",
  delivered: "Delivered", cancelled: "Cancelled", refunded: "Refunded",
};
const statusLabel = (o) => STATUS_LABEL[o.status] || esc(o.status);

// A password input with a Show/Hide button inside it. label may hold markup.
const passwordField = (label, name, autocomplete) => `
      <label class="field"><span>${label}</span><span class="pw-wrap">
        <input type="password" name="${name}" required minlength="8" maxlength="200" autocomplete="${autocomplete}" />
        <button class="pw-toggle" type="button" data-act="pw" aria-label="Show password" aria-pressed="false">Show</button></span></label>`;

// Puts the cursor in a dialog's first form field, so the shopper can type at once.
const focusFirstField = (root) => root.querySelector("form input:not([type=hidden])")?.focus();

const nameOf = (u) => [u?.firstName, u?.lastName].filter(Boolean).join(" ") || u?.email;

// ---- order history / detail -----------------------------------------------------

function ordersHTML(orders) {
  if (!orders.length) return '<p class="muted">No orders yet.</p>';
  return `<ul class="order-list">${orders.map((o) => `
    <li><button type="button" class="order-row" data-order="${esc(o.orderNumber)}">
      <span><strong>${esc(o.orderNumber)}</strong><small class="muted">${fmtDate(o.placedAt)}</small></span>
      <span class="status s-${esc(o.status)}">${statusLabel(o)}</span>
      <span class="order-total">${money(o.totalCents)}</span>
    </button></li>`).join("")}</ul>`;
}

// ---- signed-out view ------------------------------------------------------------

let mode = "login"; // login | register
let editingAddress = null;
let myOrders = [];

function guestView() {
  const form = mode === "login" ? `
    <form id="login-form" class="acct-section">
      <label class="field"><span>Email</span><input type="email" name="email" required maxlength="254" autocomplete="email" /></label>
      ${passwordField("Password", "password", "current-password")}
      <p class="form-error" role="alert" hidden></p>
      <button class="btn btn-gold btn-block" type="submit">Sign in</button>
    </form>
    <p class="center muted small">New here? <button class="link-btn" type="button" data-act="mode">Create an account</button></p>` : `
    <form id="register-form" class="acct-section">
      <div class="field-row">
        <label class="field"><span>First name</span><input name="firstName" maxlength="100" autocomplete="given-name" /></label>
        <label class="field"><span>Last name</span><input name="lastName" maxlength="100" autocomplete="family-name" /></label>
      </div>
      <label class="field"><span>Email</span><input type="email" name="email" required maxlength="254" autocomplete="email" /></label>
      ${passwordField('Password <span class="muted">(at least 8 characters)</span>', "password", "new-password")}
      <p class="form-error" role="alert" hidden></p>
      <button class="btn btn-gold btn-block" type="submit">Create account</button>
    </form>
    <p class="center muted small">Have an account? <button class="link-btn" type="button" data-act="mode">Sign in</button></p>`;
  return dialogHead("Account", "Sign in to check out faster and track your orders.") + form + `
    <p class="center muted small">Just tracking a delivery? <button class="link-btn" type="button" data-act="lookup">Order status</button></p>`;
}

// ---- signed-in view -------------------------------------------------------------

function addressesHTML(user) {
  const list = user.addresses.map((a) => `
    <li class="addr">
      <div>
        <p><strong>${esc(a.label || "Home")}${a.isDefault ? ' <span class="tag ok">Default</span>' : ""}</strong></p>
        <p class="muted small">${esc(a.recipientName)} · ${esc(a.phone)}</p>
        <p class="muted small">${[a.line1, a.barangay, a.city, a.province, a.postalCode, a.region].filter(Boolean).map(esc).join(", ")}</p>
      </div>
      <div class="addr-actions">
        ${a.isDefault ? "" : `<button class="link-btn" type="button" data-addr-default="${esc(a._id)}">Make default</button>`}
        <button class="link-btn" type="button" data-addr-edit="${esc(a._id)}">Edit</button>
        <button class="link-btn" type="button" data-addr-del="${esc(a._id)}">Remove</button>
      </div>
    </li>`).join("");
  return `<ul class="addr-list">${list || '<li class="muted small">No saved addresses yet.</li>'}</ul>`;
}

function userView(user) {
  return dialogHead(`Hi, ${esc(nameOf(user).split(" ")[0])}`, esc(user.email)) + `
    ${user.role === "admin" ? `<p class="center"><a class="btn btn-ghost" href="/admin/">Open admin panel</a></p>` : ""}
    <section class="acct-section"><h3 class="pd-h">Order history</h3><div data-orders><p class="muted small">Loading…</p></div></section>
    <section class="acct-section">
      <h3 class="pd-h">Profile</h3>
      <form id="profile-form" class="field-row-2">
        <label class="field"><span>First name</span><input name="firstName" value="${esc(user.firstName || "")}" maxlength="100" autocomplete="given-name" /></label>
        <label class="field"><span>Last name</span><input name="lastName" value="${esc(user.lastName || "")}" maxlength="100" autocomplete="family-name" /></label>
        <label class="field"><span>Mobile number</span><input name="phone" value="${esc(user.phone || "")}" maxlength="30" autocomplete="tel" /></label>
        <button class="btn btn-ghost" type="submit">Save</button>
      </form>
      <p class="form-ok" role="status" hidden></p>
      <p class="form-error" role="alert" hidden></p>
    </section>
    <section class="acct-section">
      <h3 class="pd-h">Password</h3>
      <form id="password-form" class="field-row-2">
        ${passwordField("Current password", "currentPassword", "current-password")}
        ${passwordField("New password", "newPassword", "new-password")}
        <button class="btn btn-ghost" type="submit">Change password</button>
      </form>
      <p class="form-ok" role="status" hidden></p>
      <p class="form-error" role="alert" hidden></p>
    </section>
    <section class="acct-section">
      <h3 class="pd-h">Addresses</h3>
      ${addressesHTML(user)}
      <form id="address-form">
        <p class="muted small">${editingAddress ? "Editing address — save to update it." : "Add a shipping address:"}</p>
        <div class="field-row">
          <label class="field"><span>Label</span><input name="label" value="Home" maxlength="50" /></label>
          <label class="field"><span>Recipient</span><input name="recipientName" required maxlength="120" autocomplete="name" /></label>
        </div>
        <div class="field-row">
          <label class="field"><span>Mobile number</span><input name="phone" required maxlength="30" autocomplete="tel" /></label>
          <label class="field"><span>Street / building</span><input name="line1" required maxlength="200" autocomplete="address-line1" /></label>
        </div>
        <div class="field-row">
          <label class="field"><span>Barangay</span><input name="barangay" maxlength="120" /></label>
          <label class="field"><span>City</span><input name="city" required maxlength="120" autocomplete="address-level2" /></label>
        </div>
        <div class="field-row">
          <label class="field"><span>Province</span><input name="province" required maxlength="120" autocomplete="address-level1" /></label>
          <label class="field"><span>Postal code</span><input name="postalCode" required maxlength="12" autocomplete="postal-code" /></label>
        </div>
        <label class="field"><span>Region (for shipping)</span><select name="region" required>
          <option value="">Select region…</option>
          ${state.rates.map((r) => `<option value="${esc(r.region)}">${esc(r.region)}</option>`).join("")}
        </select></label>
        <p class="form-error" role="alert" hidden></p>
        <button class="btn btn-ghost" type="submit">${editingAddress ? "Update address" : "Add address"}</button>
        ${editingAddress ? `<button class="btn btn-ghost" type="button" data-act="addr-cancel">Cancel edit</button>` : ""}
      </form>
    </section>
    <div class="acct-actions">
      <button class="btn btn-ghost btn-block" type="button" data-act="signout">Sign out</button>
    </div>`;
}

// ---- rendering ---------------------------------------------------------------

const identity = (u) => (u ? `${u.id}|${u.role}` : "guest");
let shownAs = null; // the account and role the open dialog was drawn for

function renderAccount() {
  shownAs = identity(state.user);
  dlg.innerHTML = state.user ? userView(state.user) : guestView();
  if (state.user) loadMyOrders();
}

// Another account or a changed role redraws at once, so the admin link never outlives the admin session.
// Profile and address saves keep the same identity and are left alone.
on("user", () => { if (dlg.open && identity(state.user) !== shownAs) { editingAddress = null; renderAccount(); } });

// Account controls, the admin link among them, are drawn from the server's answer, never from a stale copy.
export async function openAccount() {
  editingAddress = null;
  dlg.innerHTML = dialogHead("Account") + '<p class="muted small center">Checking your session…</p>';
  openDialog(dlg);
  await refreshSession();
  if (!dlg.open) return;
  renderAccount();
  if (!state.user) focusFirstField(dlg);
}

// root: the dialog whose order list to fill (the account, or Order status).
async function loadMyOrders(root = dlg) {
  if (!state.user) return;
  const userId = state.user.id;
  try {
    const orders = await api("orders/mine");
    if (state.user?.id !== userId) return; // another account signed in while this loaded
    const box = root.querySelector("[data-orders]");
    if (box) box.innerHTML = ordersHTML(orders);
    myOrders = orders;
  } catch {
    const box = root.querySelector("[data-orders]");
    if (box) box.innerHTML = '<p class="muted small">Could not load your orders.</p>';
  }
}

// ---- order detail / tracking ----------------------------------------------------

const STEP_OF_STATUS = { pending: 0, paid: 1, processing: 1, shipped: 2, delivered: 3 };

function timelineHTML(o) {
  const current = STEP_OF_STATUS[o.status];
  if (current === undefined) return `<p class="status s-${esc(o.status)} big">${statusLabel(o)}</p>`;
  const steps = ["Order placed", o.payments[0]?.provider === "cod" ? "Confirmed" : "Paid", "Shipped", "Delivered"];
  return `<ol class="timeline">${steps.map((label, i) =>
    `<li class="${i <= current ? "is-done" : ""}${i === current ? " is-current" : ""}"${i === current ? ' aria-current="step"' : ""}><span></span>${label}</li>`).join("")}</ol>`;
}

// How the payment stands, in the shopper's words: cash on delivery is not "unpaid", it is paid at the door.
function paymentText(o) {
  const provider = o.payments[0]?.provider;
  if (o.paymentStatus === "unpaid") return provider === "cod" ? "pay when it arrives" : "waiting for payment";
  return o.paymentStatus.replace(/_/g, " ");
}

// When an order still on its way should arrive, from the region's delivery time.
function etaHTML(o) {
  const rate = state.rates.find((r) => r.region === o.region);
  if (!rate || !["pending", "paid", "processing", "shipped"].includes(o.status)) return "";
  return `<p class="muted small">Usually arrives ${rate.etaDays[0]}–${rate.etaDays[1]} days after it ships.</p>`;
}

export function showOrder(o) {
  const a = o.shippingAddress;
  const shipments = (o.shipments || []).map((s) =>
    `<p class="small">${[s.carrier && esc(s.carrier), s.trackingNumber && `tracking <strong>${esc(s.trackingNumber)}</strong>`,
      esc(s.status.replace(/_/g, " "))].filter(Boolean).join(" · ")}</p>`).join("");
  info.innerHTML = dialogHead(`Order ${esc(o.orderNumber)}`, `Placed ${fmtDate(o.placedAt, true)}`) + `
    <div class="info-body">
      ${timelineHTML(o)}
      ${shipments}
      ${etaHTML(o)}
      ${gcashPayHTML(o)}
      <ul class="lines lines-compact">${o.items.map((i) => `
        <li class="line"><div class="line-info"><p class="line-name">${i.quantity} × ${esc(i.productName)}</p>
          ${i.variantName !== "Standard" ? `<p class="muted small">${esc(i.variantName)}</p>` : ""}</div>
          <span class="line-price">${money(i.lineTotalCents)}</span></li>`).join("")}</ul>
      <dl class="summary">
        <div><dt>Subtotal</dt><dd>${money(o.subtotalCents)}</dd></div>
        <div><dt>Shipping</dt><dd>${o.shippingCents ? money(o.shippingCents) : "Free"}</dd></div>
        <div class="total"><dt>Total</dt><dd>${money(o.totalCents)}</dd></div>
      </dl>
      <p class="muted small">Ship to ${[a.recipientName || a.name, a.line1, a.barangay, a.city, a.province].filter(Boolean).map(esc).join(", ")} · Payment: ${esc(paymentLabel(o.payments[0]?.provider))} (${esc(paymentText(o))})</p>
      ${o.notes ? `<p class="muted small">Notes: ${esc(o.notes)}</p>` : ""}
    </div>`;
  openDialog(info);
}

// ---- events ---------------------------------------------------------------------

// Shows one message for a form and hides the other kind. The messages sit in the form's section.
function formMessage(form, text, ok = false) {
  const box = form.closest(".acct-section") ?? form;
  for (const el of box.querySelectorAll(".form-ok, .form-error")) {
    const mine = el.classList.contains(ok ? "form-ok" : "form-error");
    el.textContent = mine ? text : "";
    el.hidden = !mine;
  }
}

dlg.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-act], [data-order], [data-addr-edit], [data-addr-del], [data-addr-default]");
  if (!btn) return;
  if (btn.dataset.order) {
    const order = myOrders.find((o) => o.orderNumber === btn.dataset.order);
    if (order) showOrder(order);
    return;
  }
  if (btn.dataset.addrEdit) {
    editingAddress = state.user.addresses.find((a) => a._id === btn.dataset.addrEdit) || null;
    if (editingAddress) { renderAccount(); prefillAddressForm(); }
    return;
  }
  if (btn.dataset.addrDel) {
    if (!window.confirm("Remove this address?")) return;
    busy(btn, () => api(`auth/me/addresses/${btn.dataset.addrDel}`, { method: "DELETE" }).then(setUser).then(renderAccount).catch(addressError));
    return;
  }
  if (btn.dataset.addrDefault) {
    busy(btn, async () => {
      try {
        const body = { ...currentAddress(btn.dataset.addrDefault), isDefault: true };
        setUser(await api(`auth/me/addresses/${btn.dataset.addrDefault}`, { method: "PATCH", body }));
        renderAccount();
      } catch (err) { addressError(err); }
    });
    return;
  }
  const act = btn.dataset.act;
  if (act === "mode") { mode = mode === "login" ? "register" : "login"; renderAccount(); focusFirstField(dlg); }
  if (act === "pw") {
    const input = btn.parentElement.querySelector("input");
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    btn.textContent = show ? "Hide" : "Show";
    btn.setAttribute("aria-pressed", String(show));
  }
  if (act === "lookup") openOrderLookup();
  if (act === "signout") busy(btn, () => { myOrders = []; editingAddress = null; return logout().then(renderAccount); });
  if (act === "addr-cancel") { editingAddress = null; renderAccount(); }
});

// Runs one request per control: further clicks are ignored until it settles.
async function busy(control, run) {
  if (!control || control.disabled) return;
  control.disabled = true;
  try { await run(); } finally { control.disabled = false; }
}

function currentAddress(id) {
  const a = state.user.addresses.find((x) => x._id === id);
  if (!a) throw new Error("That address no longer exists.");
  const { _id, isDefault, ...rest } = a;
  return rest;
}

function prefillAddressForm() {
  if (!editingAddress) return;
  const form = dlg.querySelector("#address-form");
  if (!form) return;
  for (const key of ["label", "recipientName", "phone", "line1", "barangay", "city", "province", "postalCode", "region"]) {
    if (form.elements[key]) form.elements[key].value = editingAddress[key] || "";
  }
}

function addressError(err) {
  const form = dlg.querySelector("#address-form");
  if (form) formMessage(form, err.message);
}

dlg.addEventListener("submit", async (e) => {
  const form = e.target;
  const id = form.id;
  if (!["login-form", "register-form", "profile-form", "password-form", "address-form"].includes(id)) return;
  e.preventDefault();
  const fields = Object.fromEntries(new FormData(form));
  const submit = form.querySelector('[type="submit"]');
  if (submit?.disabled) return; // a second click or Enter while the first request runs
  if (submit) submit.disabled = true;
  const restore = busyLabel(submit, BUSY[id]);

  try {
    if (id === "login-form" || id === "register-form") {
      const user = await api(id === "login-form" ? "auth/login" : "auth/register", { method: "POST", body: fields });
      if (user.role === "admin") return location.assign("/admin/"); // admins work in the admin panel, not the store
      setUser(user);
      mode = "login";
      renderAccount();
    } else if (id === "profile-form") {
      const user = await api("auth/me", { method: "PATCH", body: fields });
      setUser(user);
      formMessage(form, "Profile saved.", true);
    } else if (id === "password-form") {
      await api("auth/me/password", { method: "PUT", body: fields });
      form.reset();
      formMessage(form, "Password changed.", true);
    } else if (id === "address-form") {
      const user = editingAddress
        ? await api(`auth/me/addresses/${editingAddress._id}`, { method: "PATCH", body: fields })
        : await api("auth/me/addresses", { method: "POST", body: fields });
      setUser(user);
      editingAddress = null;
      renderAccount();
    }
  } catch (err) {
    formMessage(form, err.message);
  } finally {
    restore();
    if (submit) submit.disabled = false;
  }
});

const BUSY = {
  "login-form": "Signing in…", "register-form": "Creating account…", "profile-form": "Saving…",
  "password-form": "Changing password…", "address-form": "Saving address…",
};

// ---- guest order lookup -------------------------------------------------------

// Signed in: the account's orders come first, one tap each. The form below finds any other order;
// it starts filled with this shopper's email, and for a guest with their last order number too.
export function openOrderLookup() {
  const last = state.user ? null : readStored(LAST_DETAILS_KEY, null);
  const email = state.user?.email || last?.email || "";
  info.innerHTML = dialogHead("Order status", state.user ? "" : "Enter the order number from your confirmation and the email you used.") +
    (state.user ? `<section class="info-body"><h3 class="pd-h">Your orders</h3><div data-orders><p class="muted small">Loading…</p></div></section>` : "") + `
    <form class="info-body" id="lookup-form">
      ${state.user ? '<h3 class="pd-h">Track another order</h3>' : ""}
      <label class="field"><span>Order number</span><input name="orderNumber" placeholder="BZ-XXXXXXXX" required maxlength="40" autocomplete="off" value="${esc(last?.orderNumber || "")}" /></label>
      <label class="field"><span>Email</span><input type="email" name="email" required autocomplete="email" value="${esc(email)}" /></label>
      <p class="form-error" role="alert" hidden></p>
      <button class="btn btn-gold btn-block" type="submit">Track order</button>
    </form>`;
  openDialog(info);
  if (state.user) loadMyOrders(info);
  // The first empty field, or the button when everything is already filled in.
  const form = info.querySelector("#lookup-form");
  ([...form.querySelectorAll("input")].find((i) => !i.value) ?? form.querySelector('[type="submit"]')).focus();
}

info.addEventListener("click", (e) => {
  const order = myOrders.find((o) => o.orderNumber === e.target.closest("[data-order]")?.dataset.order);
  if (order) showOrder(order);
});

info.addEventListener("submit", async (e) => {
  if (e.target.id !== "lookup-form") return;
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  const error = e.target.querySelector(".form-error");
  const submit = e.target.querySelector('[type="submit"]');
  if (submit.disabled) return;
  submit.disabled = true;
  const restore = busyLabel(submit, "Looking up order…");
  try {
    const order = await api(`orders/lookup?orderNumber=${encodeURIComponent(f.orderNumber.trim())}&email=${encodeURIComponent(f.email.trim())}`);
    error.hidden = true;
    showOrder(order);
  } catch (err) {
    error.textContent = err.message;
    error.hidden = false;
  } finally {
    restore();
    submit.disabled = false;
  }
});

// ---- shipping rates -----------------------------------------------------------

export function openShippingInfo() {
  info.innerHTML = dialogHead("Shipping & delivery", "Rates are per order. Prices include VAT.") + `
    <div class="info-body">
      <table class="specs rates"><thead><tr><th>Region</th><th>Fee</th><th>Free over</th><th>Delivery</th></tr></thead><tbody>
      ${state.rates.map((r) => `<tr><th scope="row">${esc(r.region)}</th><td>${money(r.feeCents)}</td>
        <td>${r.freeOverCents ? money(r.freeOverCents) : "-"}</td><td>${r.etaDays[0]}–${r.etaDays[1]} days</td></tr>`).join("")}
      </tbody></table>
      <p class="muted small">Orders ship from our Manila and Cebu warehouses. You'll get a tracking number once your order is on its way. Cash on delivery is available nationwide.</p>
    </div>`;
  openDialog(info);
}
