// Homepage sections: category nav + mega menus, the hero specimen, category list, why-us tiles,
// brand card, newsletter.

import { esc, money, busyLabel } from "./util.js";
import { state, api } from "./store.js";
import { fieldClass } from "./cards.js";

// ---- navigation --------------------------------------------------------------

export function renderNav() {
  const el = document.getElementById("main-nav");
  const tops = state.categories.map((c) => {
    if (!c.children.length) {
      return `<li class="nav-item"><a class="nav-link" href="#catalog" data-link="#category=${esc(c.slug)}">${esc(c.name)}</a></li>`;
    }
    const kids = c.children.map((k) =>
      `<li><a href="#catalog" data-link="#category=${esc(k.slug)}" class="mega-link">${esc(k.name)}</a></li>`).join("");
    return `<li class="nav-item has-menu">
      <a class="nav-link" href="#catalog" data-link="#category=${esc(c.slug)}" aria-haspopup="true">${esc(c.name)}
        <svg class="caret" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></a>
      <div class="mega">
        <ul class="mega-list">${kids}</ul>
        <a class="mega-all" href="#catalog" data-link="#category=${esc(c.slug)}">All ${esc(c.name.toLowerCase())}</a>
      </div></li>`;
  }).join("");
  el.innerHTML = `
    <ul class="nav-list">
      <li class="nav-item"><a class="nav-link" href="#catalog" data-link="#category=all">All gear</a></li>
      ${tops}
      <li class="nav-item"><a class="nav-link is-hot" href="#catalog" data-link="#deals">Deals</a></li>
      <li class="nav-item"><a class="nav-link" href="#catalog" data-link="#preorders">Pre-orders</a></li>
    </ul>
    <ul class="nav-list nav-aux">
      <li class="nav-item"><button class="nav-link" type="button" data-link="#order-status">Track an order</button></li>
      <li class="nav-item"><button class="nav-link" type="button" data-link="#shipping">Shipping</button></li>
    </ul>`;
}

// Text tabs above the catalog grid.
export function renderFilterChips() {
  const chips = [["all", "All"], ...state.categories.map((c) => [c.slug, c.name]), ["deals", "Deals"], ["preorders", "Pre-orders"]];
  document.getElementById("filters").innerHTML = chips.map(([slug, name]) =>
    `<button class="filter" type="button" data-category="${esc(slug)}" aria-pressed="false">${esc(name)}</button>`).join("");
}

// ---- hero specimen: one real product from the shelf, with its live price and stock ----

let specimens = [];
let shown = 0;

const photoOf = (p) => (p.imageUrl ? `<img src="${esc(p.imageUrl)}" alt="${esc(p.images[0]?.alt || p.name)}" draggable="false" />` : "");

function stockLine(p) {
  if (p.isPreorder) return "Pre-order, ships on release";
  if (!p.inStock) return "Out of stock for now";
  if (p.stock <= 3) return `Only ${p.stock} left in stock`;
  return `${p.stock} in stock, ships in 1 to 3 days in Metro Manila`;
}

// dir: -1 or 1 when the shopper steps through, so the next product is dealt in from that side.
function drawSpecimen(dir = 0) {
  const el = document.getElementById("specimen");
  const p = specimens[shown];
  if (!p) return;
  el.className = `specimen ${fieldClass(p)}`;
  if (dir) {
    el.style.setProperty("--from", `${dir * 48}px`);
    void el.offsetWidth; // restart the animation on every step
    el.classList.add("is-dealt");
  }
  el.innerHTML = `
    <button class="specimen-photo" type="button" data-link="#product=${esc(p.slug)}" aria-label="View ${esc(p.name)}">${photoOf(p)}</button>
    <div class="specimen-caption">
      <p class="specimen-count">${shown + 1} of ${specimens.length} on the shelf today</p>
      <p class="specimen-name"><button type="button" data-link="#product=${esc(p.slug)}">${esc(p.name)}</button></p>
      <p class="specimen-price">${money(p.priceCents)}${p.compareAtCents ? ` <s>${money(p.compareAtCents)}</s>` : ""}</p>
      <p class="specimen-stock">${esc(stockLine(p))}</p>
    </div>`;
}

// Called on load and again after every order (stock changes), keeping the shown product.
export function renderSpecimen() {
  const current = specimens[shown]?.slug;
  specimens = state.products.filter((p) => p.imageUrl && p.inStock && !p.isPreorder)
    .sort((a, b) => b.reviewCount - a.reviewCount).slice(0, 8);
  shown = Math.max(0, specimens.findIndex((p) => p.slug === current));
  document.querySelector(".specimen-controls").hidden = specimens.length < 2;
  const inStock = state.products.filter((p) => p.inStock && !p.isPreorder).length;
  if (inStock) document.getElementById("hero-count").textContent = `${inStock} products, every one in stock in Manila or Cebu`;
  drawSpecimen();
}

// Steps to the next (1) or previous (-1) product. Focus inside the specimen moves to the new one, so arrow keys keep working.
function step(dir) {
  if (specimens.length < 2) return;
  const el = document.getElementById("specimen");
  const hadFocus = el.contains(document.activeElement);
  shown = (shown + dir + specimens.length) % specimens.length;
  drawSpecimen(dir);
  if (hadFocus) el.querySelector(".specimen-photo")?.focus();
}

document.querySelector(".specimen-controls").addEventListener("click", (e) => {
  const b = e.target.closest("[data-specimen]");
  if (b) step(Number(b.dataset.specimen));
});

document.querySelector(".hero-stage").addEventListener("keydown", (e) => {
  const dir = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (dir) { e.preventDefault(); step(dir); }
});

// Swipe the specimen sideways to step. A swipe is not a tap, so it never opens the product.
{
  const el = document.getElementById("specimen");
  let startX = null;
  let swiped = false;
  el.addEventListener("pointerdown", (e) => { startX = e.clientX; swiped = false; });
  el.addEventListener("pointercancel", () => { startX = null; });
  el.addEventListener("pointerup", (e) => {
    if (startX === null) return;
    const dx = e.clientX - startX;
    startX = null;
    if (Math.abs(dx) < 50) return;
    swiped = true;
    step(dx < 0 ? 1 : -1);
  });
  el.addEventListener("click", (e) => { if (swiped) { swiped = false; e.preventDefault(); e.stopPropagation(); } }, true);
}

// ---- category list: one real product as each bullet ------------------------------

export function renderCategoryTiles() {
  const leaves = state.categories.flatMap((c) => (c.children.length ? c.children : [c])).filter((c) => c.productCount);
  document.getElementById("cat-tiles").innerHTML = leaves.map((c) => {
    const p = state.products.find((x) => x.category === c.slug && x.imageUrl);
    return `<a class="cat-row" href="#catalog" data-link="#category=${esc(c.slug)}">
      <span class="cat-photo ${p ? fieldClass(p) : "field-navy"}">${p ? `<img src="${esc(p.imageUrl)}" alt="" loading="lazy" />` : ""}</span>
      <span class="cat-name">${esc(c.name)}</span>
      <span class="cat-count">${c.productCount} item${c.productCount === 1 ? "" : "s"}</span></a>`;
  }).join("");
}

// ---- why buy from us --------------------------------------------------------------

// Banner links come from the database: a "#..." link is handled in-page, and only site paths
// and http(s) URLs are followed, so a stored "javascript:" link can never run.
const safeHref = (link) => (/^(https?:\/\/|\/(?!\/))/i.test(link || "") ? link : "#catalog");

export function renderWhy() {
  const rates = state.rates.filter((r) => r.freeOverCents);
  const [first, ...others] = rates;
  document.getElementById("why-figure").innerHTML = first ? `
    <p class="figure">${money(first.freeOverCents)}</p>
    <p>Spend this and shipping in ${esc(first.region)} is free.
      ${others.length ? `${others.map((r) => `${esc(r.region)} over ${money(r.freeOverCents)}`).join(", ")}.` : ""}</p>` : "";

  document.getElementById("why-banners").innerHTML = state.banners.length ? `<ul class="banner-list">${state.banners.map((b) => `
    <li><a href="${esc(safeHref(b.ctaLink))}" data-link="${esc(b.ctaLink || "")}">${esc(b.title)}</a>
      ${b.subtitle ? `<p>${esc(b.subtitle)}</p>` : ""}</li>`).join("")}</ul>` : "";

  // One photograph from the shelf: the best-reviewed one not already opening the hero.
  const p = [...state.products].filter((x) => x.imageUrl && !x.images[0]?.dark && x !== specimens[0])
    .sort((a, b) => b.reviewCount - a.reviewCount)[0];
  document.getElementById("why-photo").innerHTML = p ? `
    <img src="${esc(p.imageUrl)}" alt="${esc(p.images[0]?.alt || p.name)}" loading="lazy" />
    <figcaption>${esc(p.name)}, ${money(p.priceCents)}</figcaption>` : "";

  // The newsletter and footer stamp carry two more pictures from the shelf: cut-out shots, which print cleanly.
  const pics = state.products.filter((x) => x.imageUrl && !x.images[0]?.dark && x !== p);
  const nl = pics.find((x) => x.category === "controllers") || pics[0];
  const stamp = pics.find((x) => x.category === "headsets") || pics[1];
  document.getElementById("signup-photo").innerHTML = nl ? `<img src="${esc(nl.imageUrl)}" alt="" loading="lazy" />` : "";
  document.getElementById("stamp").innerHTML = stamp ? `<img src="${esc(stamp.imageUrl)}" alt="" loading="lazy" />` : "";
}

// ---- brands --------------------------------------------------------------------

export function renderBrands() {
  document.getElementById("brand-strip").innerHTML = state.brands.map((b) =>
    `<button type="button" data-brand="${esc(b.name)}">${esc(b.name)}</button>`).join(" ");
}

// ---- newsletter ----------------------------------------------------------------

export function setupNewsletter() {
  const form = document.getElementById("newsletter-form");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const button = form.querySelector("button");
    const error = form.querySelector(".form-error");
    if (button.disabled) return;
    button.disabled = true;
    const restore = busyLabel(button, "Subscribing…");
    try {
      await api("newsletter", { method: "POST", body: { email: form.elements.email.value } });
      form.innerHTML = '<p class="newsletter-done" role="status">You\'re on the list. Watch your inbox for drops and deals.</p>';
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
      button.disabled = false;
      restore();
    }
  });
}
