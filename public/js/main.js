// Entry point: loads data, renders the page and wires up shared interactions.

import { esc, money, showToast, openDialog, setupDialog, dialogHead, renderInto, replay } from "./util.js";
import { state, on, loadCatalog, loadSession, loadSaved, refreshCart, refreshSession, addToCart, toggleWish, wishCount, readStored, writeStored } from "./store.js";
import { cardHTML, renderRail, railProducts, renderCatalog, syncHearts, catalog } from "./cards.js";
import { renderNav, renderFilterChips, renderSpecimen, renderCategoryTiles, renderWhy, renderBrands, setupNewsletter } from "./home.js";
import { openProduct } from "./product.js";
import { openCart } from "./cart.js";
import { openAccount, openOrderLookup, openShippingInfo } from "./account.js";

const wishDrawer = document.getElementById("wishlist-drawer");
const searchInput = document.getElementById("search-input");
const searchClear = document.getElementById("search-clear");
setupDialog(wishDrawer);

// Product photos fade in once loaded instead of popping in (the CSS hides them until then, motion allowed).
for (const type of ["load", "error"]) {
  document.addEventListener(type, (e) => { if (e.target.tagName === "IMG") e.target.classList.add("is-loaded"); }, true);
}

// ---- browsing ------------------------------------------------------------------

function browse({ filter = "all", query = "" } = {}) {
  catalog.filter = filter;
  catalog.query = query;
  searchInput.value = query;
  syncSearchClear();
  renderCatalog();
}

function browseAndScroll(options) {
  browse(options);
  document.getElementById("catalog").scrollIntoView({ behavior: "smooth", block: "start" });
}

// ---- navigation links: "#category=gpus", "#product=slug", "#deals", ... -------

function followLink(link) {
  if (!link) return false;
  const [key, value] = link.replace(/^#/, "").split("=");
  if (key === "category") browseAndScroll({ filter: value || "all" });
  else if (key === "home") { browse(); window.scrollTo({ top: 0, behavior: "instant" }); }
  else if (key === "deals" || key === "preorders") browseAndScroll({ filter: key });
  else if (key === "product") openProduct(value);
  else if (key === "order-status") openOrderLookup();
  else if (key === "shipping") openShippingInfo();
  else if (key === "account") openAccount();
  else if (key === "cart") openCart();
  else return false;
  return true;
}

document.addEventListener("click", (e) => {
  const a = e.target.closest("[data-link]");
  if (a && followLink(a.dataset.link)) {
    e.preventDefault();
    if (a.closest(".has-menu")) document.activeElement?.blur(); // close the mega menu
  }
});

// ---- product card actions (grid, rails, wishlist drawer) -----------------------

document.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-action]");
  const card = btn && btn.closest(".card[data-slug]");
  const p = card && state.bySlug[card.dataset.slug];
  if (!p) return;
  const action = btn.dataset.action;

  if (action === "open") return openProduct(p.slug);

  if (action === "wish") {
    const added = toggleWish(p.slug);
    if (added) replay(btn, "is-popped");
    showToast(added ? `Saved: ${esc(p.name)}` : "Removed from wishlist", added ? null : () => toggleWish(p.slug));
    return;
  }

  if (action === "add") {
    try {
      addToCart(p.defaultVariantId);
    } catch (err) {
      showToast(esc(err.message));
      return;
    }
    const label = btn.querySelector("span");
    const before = label.textContent;
    btn.disabled = true;
    btn.classList.add("is-added");
    label.textContent = "Added";
    showToast(`Added to cart, ${money(p.priceCents)} <button class="toast-link" type="button" data-link="#cart">View cart</button>`);
    setTimeout(() => { btn.classList.remove("is-added"); label.textContent = before; btn.disabled = false; }, 1400);
  }
});

// ---- header ----------------------------------------------------------------------

document.getElementById("cart-btn").addEventListener("click", openCart);
document.getElementById("account-btn").addEventListener("click", openAccount);
document.getElementById("wishlist-btn").addEventListener("click", openWishlist);

// Christmas theme toggle, remembered in this browser.
const XMAS_KEY = "blitzcrank-xmas";
const xmasBtn = document.getElementById("xmas-btn");
function setXmas(on) {
  document.documentElement.classList.toggle("xmas", on);
  xmasBtn.setAttribute("aria-pressed", String(on));
  writeStored(XMAS_KEY, on);
}
setXmas(readStored(XMAS_KEY, false) === true);
xmasBtn.addEventListener("click", () => setXmas(xmasBtn.getAttribute("aria-pressed") !== "true"));

// The account button reflects the session: "Sign in" for guests, a greeting for members.
function updateAccountButton() {
  const btn = document.getElementById("account-btn");
  const label = btn.querySelector(".action-label");
  const first = state.user ? (state.user.firstName || state.user.email.split("@")[0]) : null;
  btn.setAttribute("aria-label", state.user ? `Account: ${state.user.email}` : "Sign in or view orders");
  label.textContent = state.user ? `Hi, ${first}` : "Sign in";
}
on("user", updateAccountButton);

let countersReady = false; // no bump for what was already saved when the page loads

function setCounter(id, name, n) {
  const badge = document.getElementById(`${id}-count`);
  const grew = n > Number(badge.textContent);
  badge.textContent = n;
  if (grew && countersReady) replay(badge, "is-bumped");
  badge.hidden = n === 0;
  document.getElementById(`${id}-btn`).setAttribute("aria-label", `${name}, ${n} item${n === 1 ? "" : "s"}`);
}

function updateCounters() {
  setCounter("cart", "Cart", state.cart ? state.cart.itemCount : 0);
  setCounter("wishlist", "Wishlist", wishCount());
}

// ---- wishlist drawer -----------------------------------------------------------

function renderWishlist() {
  const items = Object.keys(state.wished).map((s) => state.bySlug[s]).filter(Boolean);
  renderInto(wishDrawer, dialogHead(`Wishlist <span class="muted">(${items.length})</span>`, state.user ? "Saved to your account." : "Saved on this device. Sign in to keep it.") +
    (items.length
      ? `<div class="wish-grid">${items.map(cardHTML).join("")}</div>`
      : `<div class="drawer-empty"><p class="empty-title">Nothing saved yet</p>
           <p class="muted">Tap the heart on any product to save it here.</p>
           <button class="btn btn-gold" type="button" data-close>Browse gear</button></div>`));
}

function openWishlist() {
  renderWishlist();
  openDialog(wishDrawer);
}

// ---- catalog controls -------------------------------------------------------------

document.getElementById("filters").addEventListener("click", (e) => {
  const b = e.target.closest(".filter");
  if (!b) return;
  catalog.filter = b.dataset.category; // keeps the search text: chips narrow the results
  renderCatalog();
});

document.getElementById("sort").addEventListener("change", (e) => {
  catalog.sort = e.target.value;
  renderCatalog();
});

function syncSearchClear() { searchClear.hidden = !searchInput.value; }

searchInput.addEventListener("input", () => {
  catalog.query = searchInput.value;
  syncSearchClear();
  renderCatalog();
});
// Clears the words only; a chosen category stays.
searchClear.addEventListener("click", () => {
  searchInput.value = "";
  catalog.query = "";
  syncSearchClear();
  renderCatalog();
  searchInput.focus();
});
// "/" jumps to search from anywhere on the page, unless the shopper is typing or a dialog is open.
document.addEventListener("keydown", (e) => {
  if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open]")) return;
  if (e.target.closest?.("input, textarea, select, [contenteditable]")) return;
  e.preventDefault();
  searchInput.focus();
});
document.getElementById("search-form").addEventListener("submit", (e) => {
  e.preventDefault();
  browseAndScroll({ query: searchInput.value });
});

document.getElementById("clear-filters").addEventListener("click", () => browse());

// Brand chips search by brand.
document.getElementById("brand-strip").addEventListener("click", (e) => {
  const b = e.target.closest("[data-brand]");
  if (b) browseAndScroll({ query: b.dataset.brand });
});

// ---- re-render on state changes -------------------------------------------------

on("cart", updateCounters);
on("sync-error", () => showToast(esc(state.syncError)));
// Back on this tab: another tab may have signed in someone else, so ask the server who this is.
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refreshSession(); });
on("wishlist", () => {
  updateCounters();
  syncHearts();
  if (wishDrawer.open) renderWishlist();
});

// ---- start ------------------------------------------------------------------------

function showOffline() {
  document.getElementById("catalog-sub").textContent = "";
  document.getElementById("product-grid").innerHTML = "";
  document.querySelectorAll("[data-rail], #shop-categories, #hero, .why, .brands, .sort, #clear-filters").forEach((el) => (el.hidden = true));
  const empty = document.getElementById("empty-state");
  empty.querySelector(".empty-title").textContent = "Store is offline";
  empty.querySelector(".empty-sub").textContent = "Please refresh the page.";
  empty.hidden = false;
}

// Grey stand-ins for the cards while the catalog loads.
const SKELETON = '<div class="card is-skeleton" aria-hidden="true"><div class="card-media"></div><div class="card-body"><span></span><span></span><span></span></div></div>';

async function init() {
  setupNewsletter();
  document.getElementById("year").textContent = new Date().getFullYear();
  document.getElementById("product-grid").innerHTML = SKELETON.repeat(8);
  document.querySelectorAll("[data-rail] .rail").forEach((rail) => (rail.innerHTML = SKELETON.repeat(4)));

  try {
    await Promise.all([loadCatalog(), loadSession()]);
  } catch (err) {
    console.error("[store]", err);
    showOffline();
    return;
  } finally {
    document.body.classList.remove("is-loading");
  }
  renderNav();
  renderFilterChips();
  renderCategoryTiles();
  renderBrands();
  await loadSaved(); // the signed-in account's cart and wishlist, or this browser's for a guest
  renderProducts();
  renderWhy(); // after the hero specimen, so it picks a different photo
  on("catalog", renderProducts); // stock and prices change after an order
  countersReady = true;
  revealOnScroll();
  // Deep links like /#product=sony-ps5-pro or /#category=gpus, on load and whenever the hash changes
  // (a link pasted into this tab, Back and Forward).
  if (location.hash) followLink(location.hash);
  window.addEventListener("hashchange", () => followLink(location.hash));
}

// Parts of each homepage section fade in as they scroll into view and fade out as they leave it. Only elements
// present now are marked, so products drawn later by a filter or search show at once. The CSS animates only when motion is allowed.
function revealOnScroll() {
  if (!("IntersectionObserver" in window)) return;
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) e.target.classList.toggle("is-in", e.isIntersecting);
  }, { rootMargin: "0px 0px -8% 0px" });
  const groups = [".hero-copy > *", ".hero-stage", ".showcase-head", ".showcase .card", ".categories h2", ".cat-row",
    ".catalog-head", ".preorders-copy", ".preorders .card", ".tile", ".brand-card", ".signup-row > *", ".postcard"];
  for (const sel of groups) {
    document.querySelectorAll(sel).forEach((el, i) => {
      el.classList.add("reveal");
      el.style.setProperty("--delay", `${(i % 4) * 80}ms`);
      io.observe(el);
    });
  }
}

function renderProducts() {
  refreshCart();
  renderSpecimen();
  const rails = railProducts();
  for (const id of Object.keys(rails)) renderRail(id, rails[id]);
  renderCatalog(true);
}

init();
