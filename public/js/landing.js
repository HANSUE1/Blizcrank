// Landing page: fills the arc, the shelf list and the shipping facts from the live catalog, and runs the
// close-up's three distances. Without this script the page still reads: every section ships with plain content.

import { esc, money } from "./util.js";

const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const FIELDS = ["cream", "mist", "steel"]; // the shop's card fields (cards.js fieldClass), so a product sits on the same colour in both
const fieldOf = (p) => (p.images[0]?.dark ? "black" : FIELDS[p.id % FIELDS.length]);
const shortName = (name) => name.split(" — ")[0];
const stockText = (p) => (p.isPreorder ? "pre-order, ships on release" : p.stock <= 3 ? `only ${p.stock} left` : `${p.stock} in stock`);

document.getElementById("year").textContent = new Date().getFullYear();

let catalog = null;
try {
  const res = await fetch("api/catalog");
  if (res.ok) catalog = await res.json();
} catch {
  // Offline: the static content stays.
}

// ---- the arc ---------------------------------------------------------------------------------------

const hero = document.getElementById("hero");
const arc = document.getElementById("arc");
const nameEl = document.getElementById("arc-name");
const factEl = document.getElementById("arc-fact");
let shelf = []; // the products on the arc, in order
let current = -1;

function buildArc(products) {
  // Photos shot on white only: they melt into the light field. Best sellers first, the top one in the middle.
  const best = products.filter((p) => p.imageUrl && p.inStock && !p.images[0]?.dark)
    .sort((a, b) => b.reviewCount - a.reviewCount).slice(0, 9);
  shelf = [];
  best.forEach((p, i) => (i % 2 ? shelf.push(p) : shelf.unshift(p)));
  arc.innerHTML = shelf.map((p, i) => `
    <li><a class="arc-item" href="/shop#product=${esc(p.slug)}" data-i="${i}" draggable="false"
      aria-label="${esc(shortName(p.name))}, ${money(p.priceCents)}">
      <img src="${esc(p.imageUrl)}" alt="" width="720" height="720" draggable="false" ${Math.abs(i - shelf.indexOf(best[0])) > 2 ? 'loading="lazy"' : ""} /></a></li>`).join("");
  return shelf.indexOf(best[0]);
}

const items = () => [...arc.querySelectorAll("li")];

function setCurrent(i) {
  current = i;
  const p = shelf[i];
  if (!p) return;
  hero.dataset.field = fieldOf(p);
  nameEl.textContent = shortName(p.name);
  factEl.textContent = `${money(p.priceCents)} · ${stockText(p)}`;
  items().forEach((li, n) => li.firstElementChild.toggleAttribute("aria-current", n === i));
}

// Scale, darken and lift each product by its distance from the centre, measured in steps.
function layout() {
  const list = items();
  if (!list.length) return;
  const mid = arc.scrollLeft + arc.clientWidth / 2;
  const step = list[1] ? list[1].offsetLeft - list[0].offsetLeft : list[0].offsetWidth;
  let best = 0;
  let bestD = Infinity;
  list.forEach((li, i) => {
    const d = (li.offsetLeft + li.offsetWidth / 2 - mid) / step;
    const a = Math.min(Math.abs(d), 3.5);
    const img = li.querySelector("img");
    img.style.transform = `translateY(${(i % 2 ? -1 : 1) * Math.min(a, 1) * 7}%) scale(${0.7 ** a})`;
    img.style.filter = `brightness(${1 - 0.22 * Math.min(a, 3)})`;
    if (Math.abs(d) < bestD) { bestD = Math.abs(d); best = i; }
  });
  if (best !== current) setCurrent(best);
}

function center(i, smooth = !reduced) {
  const li = items()[i];
  if (!li) return;
  arc.scrollTo({ left: li.offsetLeft + li.offsetWidth / 2 - arc.clientWidth / 2, behavior: smooth ? "smooth" : "instant" });
}

let frame = 0;
let settle = 0;
arc.addEventListener("scroll", () => {
  arc.classList.add("is-scrolling");
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(layout);
  clearTimeout(settle);
  settle = setTimeout(() => arc.classList.remove("is-scrolling"), 120);
}, { passive: true });
addEventListener("resize", () => { layout(); center(current, false); });

// A click on a neighbour brings it forward; a click on the product in front opens it in the shop.
let dragged = false;
arc.addEventListener("click", (e) => {
  const a = e.target.closest(".arc-item");
  if (!a) return;
  if (dragged) { e.preventDefault(); return; }
  const i = Number(a.dataset.i);
  if (i !== current) { e.preventDefault(); center(i); }
});
arc.addEventListener("keydown", (e) => {
  const dir = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (!dir) return;
  e.preventDefault();
  const next = Math.max(0, Math.min(shelf.length - 1, current + dir));
  center(next);
  if (e.target !== arc) arc.querySelector(`[data-i="${next}"]`)?.focus({ preventScroll: true });
});
arc.addEventListener("focusin", (e) => {
  const a = e.target.closest(".arc-item");
  if (a && Number(a.dataset.i) !== current) center(Number(a.dataset.i));
});

// Mouse drag (touch and trackpads scroll natively).
{
  let startX = 0;
  let startLeft = 0;
  let down = false;
  arc.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    down = true; dragged = false; startX = e.clientX; startLeft = arc.scrollLeft;
  });
  addEventListener("pointermove", (e) => {
    if (!down) return;
    const dx = e.clientX - startX;
    if (!dragged && Math.abs(dx) > 6) { dragged = true; arc.classList.add("is-dragging"); }
    if (dragged) arc.scrollLeft = startLeft - dx;
  });
  addEventListener("pointerup", () => {
    if (!down) return;
    down = false;
    if (!dragged) return;
    arc.classList.remove("is-dragging");
    center(current); // settle on the product nearest the centre
    setTimeout(() => (dragged = false), 0);
  });
}

// ---- the shelf list ---------------------------------------------------------------------------------

const rowsEl = document.getElementById("shelf-rows");
const photoFig = document.querySelector(".shelf-photo");
const photoImg = document.getElementById("shelf-img");
let rows = [];

function buildShelf({ categories, products }) {
  const leaves = categories.flatMap((c) => (c.children.length ? c.children : [c])).filter((c) => c.productCount);
  rows = leaves.map((c) => {
    const ps = products.filter((p) => p.category === c.slug || p.topCategory === c.slug);
    return {
      cat: c,
      products: ps,
      from: Math.min(...ps.map((p) => p.fromPriceCents)),
      stock: ps.reduce((n, p) => n + (p.isPreorder ? 0 : p.stock), 0),
      photo: ps.find((p) => p.imageUrl && !p.images[0]?.dark) ?? ps.find((p) => p.imageUrl),
    };
  }).filter((r) => r.products.length);
  rowsEl.innerHTML = rows.map((r, i) => `
    <li data-i="${i}">
      <a class="row" href="/shop#category=${esc(r.cat.slug)}"><span class="row-name">${esc(r.cat.name)}</span><span class="row-price">from ${money(r.from)}</span></a>
      <p class="row-desc">${r.products.map((p) => esc(shortName(p.name))).join(", ")}. ${r.stock} unit${r.stock === 1 ? "" : "s"} in stock.
        <a href="/shop#category=${esc(r.cat.slug)}">Shop ${esc(r.cat.name.toLowerCase())}</a></p>
    </li>`).join("");
  setRow(0);
}

let activeRow = -1;
function setRow(i) {
  if (i === activeRow || !rows[i]) return;
  activeRow = i;
  rowsEl.querySelectorAll("li").forEach((li, n) => li.classList.toggle("is-active", n === i));
  const p = rows[i].photo;
  if (!p) return;
  photoImg.classList.add("is-swapping");
  setTimeout(() => {
    photoFig.dataset.field = fieldOf(p);
    photoImg.src = p.imageUrl;
    photoImg.alt = "";
    const show = () => photoImg.classList.remove("is-swapping");
    if (photoImg.complete) show(); else photoImg.addEventListener("load", show, { once: true });
  }, reduced ? 0 : 160);
}

rowsEl.addEventListener("pointerover", (e) => { const li = e.target.closest("li[data-i]"); if (li) setRow(Number(li.dataset.i)); });
rowsEl.addEventListener("focusin", (e) => { const li = e.target.closest("li[data-i]"); if (li) setRow(Number(li.dataset.i)); });

function watchRows() {
  if (!("IntersectionObserver" in window)) return;
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) setRow(Number(e.target.dataset.i));
  }, { rootMargin: "-48% 0px -48% 0px" });
  rowsEl.querySelectorAll("li[data-i]").forEach((li) => io.observe(li));
}

// ---- shipping facts from the real rates ------------------------------------------------------------

function fillFacts({ rates, products, brands }) {
  const [home, ...rest] = rates;
  if (home) {
    const days = (r) => `${r.etaDays[0]}–${r.etaDays[1]} days`;
    const far = rest.length ? `${Math.min(...rest.map((r) => r.etaDays[0]))}–${Math.max(...rest.map((r) => r.etaDays[1]))} days` : null;
    document.getElementById("ship-text").textContent =
      `Packed in Manila or Cebu and handed to the courier. ${home.region} in ${days(home)}` +
      `${home.freeOverCents ? `, free over ${money(home.freeOverCents)}` : ""}${far ? `; the rest of the country in ${far}` : ""}.`;
    if (home.freeOverCents) document.getElementById("return-fact").textContent = `Free delivery in ${home.region} over ${money(home.freeOverCents)}`;
  }
  document.getElementById("return-count").textContent =
    `${products.length} products from ${brands.length} brands, with today's prices and the units we actually have.`;
}

// ---- the close-up: three distances -----------------------------------------------------------------

const closeup = document.getElementById("closeup");
if ("IntersectionObserver" in window) {
  closeup.dataset.stage = "1";
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) closeup.dataset.stage = e.target.dataset.mark;
  }, { rootMargin: "-50% 0px -50% 0px" });
  closeup.querySelectorAll("[data-mark]").forEach((m) => io.observe(m));
}

// ---- entrances: each section's parts rise in, one after another ------------------------------------

function reveal() {
  if (reduced || !("IntersectionObserver" in window)) return;
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); }
  }, { rootMargin: "0px 0px -6% 0px" });
  const groups = [".hero-copy > *", ".arc-caption", ".shelf-list h2", ".shelf-list li", ".shelf-photo",
    ".step-text", ".return-text > *", ".return-object", ".postcard-message > *", ".postcard-address", ".imprint"];
  for (const sel of groups) {
    document.querySelectorAll(sel).forEach((el, i) => {
      el.classList.add("reveal");
      el.style.setProperty("--d", `${(i % 6) * 75}ms`);
      io.observe(el);
    });
  }
}

// ---- start -------------------------------------------------------------------------------------------

if (catalog) {
  const start = buildArc(catalog.products);
  buildShelf(catalog);
  fillFacts(catalog);
  requestAnimationFrame(() => { center(start, false); layout(); });
} else {
  layout();
}
watchRows();
reveal();
