import { models } from "../db/index.js";
import { fail, str, isObjectId, isImageUrl } from "./input.js";
import { CATEGORY_ART } from "../../public/js/art.js";
import { deleteUnreferenced } from "./mediaController.js";

const { Product, Category, Brand } = models;

const isAmount = (n) => Number.isSafeInteger(n) && n >= 0;

export const slugify = (name) =>
  name.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 150).replace(/^-+|-+$/g, "");

// The photos the admin attached: either uploaded to /media or an existing image
// path. Exactly one ends up primary (the card photo); the rest are the gallery.
function imageFields(body, name) {
  const images = (Array.isArray(body?.images) ? body.images : []).map((img, i) => {
    const url = str(img?.url, 2048);
    if (!url) throw fail(400, "Every image needs a photo. Remove the empty ones.");
    if (!isImageUrl(url)) throw fail(400, "Photos must be uploads, store image paths or http(s) links.");
    return {
      url,
      alt: str(img?.alt, 300) || name, // never leave the storefront an empty alt
      isPrimary: Boolean(img?.isPrimary),
      dark: Boolean(img?.dark),
      sortOrder: i,
    };
  });
  const primary = images.findIndex((i) => i.isPrimary);
  if (primary !== -1) images.unshift(...images.splice(primary, 1)); // the primary photo leads
  images.forEach((i, n) => {
    i.sortOrder = n;
    i.isPrimary = n === 0;
  });
  return images;
}

// Checks the form data and derives the product totals from its variants, so prices and stock cannot disagree.
export function productFields(body, current = []) {
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!name) throw fail(400, "Name is required.");
  if (!Array.isArray(body.variants) || !body.variants.length) throw fail(400, "Add at least one variant.");

  const variants = body.variants.map((v) => {
    const old = current.find((x) => String(x._id) === v?._id);
    const variant = {
      ...old,
      sku: old?.sku ?? (typeof v?.sku === "string" ? v.sku.trim().toUpperCase() : ""), // an existing SKU never changes
      name: typeof v?.name === "string" ? v.name.trim() : "",
      priceCents: v?.priceCents,
      compareAtCents: v?.compareAtCents ?? null,
      stock: v?.stock,
      inStock: v?.stock > 0,
    };
    if (!variant.sku || !variant.name) throw fail(400, "Every variant needs an SKU and a name.");
    if (!isAmount(variant.priceCents) || !isAmount(variant.stock)) throw fail(400, "Price and stock must be zero or more.");
    if (variant.compareAtCents !== null && !isAmount(variant.compareAtCents)) throw fail(400, "Old price must be zero or more.");
    if (variant.compareAtCents !== null && variant.compareAtCents <= variant.priceCents) throw fail(400, "Old price must be higher than the price.");
    return variant;
  });
  if (new Set(variants.map((v) => v.sku)).size !== variants.length) throw fail(400, "Each variant needs a different SKU.");

  const main = variants.find((v) => v.isDefault) ?? variants[0];
  main.isDefault = true;
  const stock = variants.reduce((sum, v) => sum + v.stock, 0);
  const images = imageFields(body, name);
  return {
    name,
    description: typeof body.description === "string" ? body.description : "",
    variants,
    variantCount: variants.length,
    priceCents: main.priceCents,
    compareAtCents: main.compareAtCents,
    fromPriceCents: Math.min(...variants.map((v) => v.priceCents)),
    stock,
    inStock: stock > 0,
    images,
    imageUrl: images[0]?.url ?? null,
  };
}

async function applyForm(product, body) {
  product.set(productFields(body, product.variants.map((v) => v.toObject())));
  product.defaultVariantId = product.variants.find((v) => v.isDefault)._id;

  // String() stops a request from passing a query operator such as {"$ne": null}.
  const [brand, category] = await Promise.all([
    Brand.findOne({ slug: String(body.brand) }),
    Category.findOne({ slug: String(body.category) }),
  ]);
  if (!brand) throw fail(400, "Choose a brand.");
  if (!category) throw fail(400, "Choose a category.");
  const top = category.parentId ? await Category.findById(category.parentId) : category;
  if (!top) throw fail(400, "That category's parent no longer exists.");
  product.set({
    brandId: brand._id, brandName: brand.name,
    categoryId: category._id, categorySlug: category.slug,
    topCategoryId: top._id, topCategorySlug: top.slug,
  });
}

async function findProduct(id) {
  const product = isObjectId(id) ? await Product.findById(id) : null;
  if (!product) throw fail(404, "Product not found.");
  return product;
}

// Uploads ("/media/<id>") a product no longer shows after this save or delete.
const goneMediaIds = (images) =>
  images.map((i) => i.url).filter((u) => u?.startsWith("/media/")).map((u) => u.slice("/media/".length));

// READ all
export async function listProducts(req, res) {
  res.json(await Product.find().sort({ _id: 1 }).lean());
}

// READ one
export async function getProduct(req, res) {
  res.json(await findProduct(req.params.id));
}

// CREATE
export async function createProduct(req, res) {
  const product = new Product();
  await applyForm(product, req.body);
  product.slug = slugify(product.name);
  if (!product.slug) throw fail(400, "Name needs at least one letter or number.");
  const [art, color] = CATEGORY_ART[product.categorySlug] ?? CATEGORY_ART[product.topCategorySlug] ?? [];
  product.card = { art, color };
  await product.save();
  res.status(201).json(product);
}

// UPDATE
export async function updateProduct(req, res) {
  const product = await findProduct(req.params.id);
  const gone = goneMediaIds(product.images);
  await applyForm(product, req.body);
  await product.save();
  await deleteUnreferenced(gone);
  res.json(product);
}

// DELETE
export async function deleteProduct(req, res) {
  const product = await findProduct(req.params.id);
  const gone = goneMediaIds(product.images);
  await product.deleteOne();
  await deleteUnreferenced(gone);
  res.status(204).end();
}
