/**
 * Fills the catalog collections from server/data/catalog.json.
 *
 *   npm run seed                 an empty database only
 *   npm run seed -- --reset      DELETES products, categories, brands, banners, shipping rates, users, carts and orders first
 *
 * Requires MONGODB_URI (defaults to mongodb://127.0.0.1:27017/blitzcrank).
 */

import catalog from "../data/catalog.json" with { type: "json" };
import { hashPassword } from "./password.js";
import { connect, disconnect, models, mongoose } from "./index.js";

const { Product, Category, Brand, Banner, ShippingRate, User, Session, Cart, Order } = models;
const SEEDED = [Product, Category, Brand, Banner, ShippingRate];

// Demo accounts for the storefront and admin login screens.
const DEMO_USERS = [
  { email: "admin@blitzcrank.test", password: "admin12345", role: "admin", isSuperAdmin: true, firstName: "Store", lastName: "Admin" },
  { email: "customer@blitzcrank.test", password: "customer12345", role: "customer", firstName: "Demo", lastName: "Customer" },
];

async function seedUsers() {
  for (const { email, password, role, isSuperAdmin = false, firstName, lastName } of DEMO_USERS) {
    const passwordHash = await hashPassword(password);
    const before = await User.findOne({ email });
    if (before) {
      before.set({ passwordHash, role, isSuperAdmin, firstName, lastName }); // keep the demo login working
      await before.save();
    } else {
      await User.create({ email, passwordHash, role, isSuperAdmin, firstName, lastName });
    }
  }
  console.log(`[seed] Users: ${DEMO_USERS.map((u) => `${u.email} (${u.role})`).join(", ")}`);
  console.log(`[seed] Passwords: admin12345 for the admin, customer12345 for the customer — change them before going live.`);
}

async function seedCategories() {
  const idBySlug = new Map();
  const add = async (list, parentId, level) => {
    for (const { slug, name, description, productCount, children = [] } of list) {
      const doc = await Category.create({ slug, name, description, productCount, parentId, level });
      idBySlug.set(slug, doc._id);
      await add(children, doc._id, level + 1);
    }
  };
  await add(catalog.categories, null, 0);
  return idBySlug;
}

async function seedBrands() {
  const docs = await Brand.insertMany(catalog.brands.map(({ slug, name, productCount }) => ({ slug, name, productCount })));
  return new Map(docs.map((b) => [b.name, b._id]));
}

function productDoc(p, brandIds, categoryIds) {
  const variants = p.variants.map(({ sku, name, options, priceCents, compareAtCents, isDefault, stock, inStock }) => ({
    _id: new mongoose.Types.ObjectId(), sku, name, options, priceCents, compareAtCents, isDefault, stock, inStock,
  }));
  return {
    slug: p.slug, name: p.name, description: p.description,
    brandId: brandIds.get(p.brand), brandName: p.brand,
    categoryId: categoryIds.get(p.category), categorySlug: p.category,
    topCategoryId: categoryIds.get(p.topCategory), topCategorySlug: p.topCategory,
    badge: p.badge, badgeLabel: p.badgeLabel,
    isPreorder: p.isPreorder, releaseDate: p.releaseDate,
    priceCents: p.priceCents, compareAtCents: p.compareAtCents, fromPriceCents: p.fromPriceCents,
    variantCount: variants.length, variants,
    defaultVariantId: (variants.find((v) => v.isDefault) ?? variants[0])._id,
    stock: p.stock, inStock: p.inStock,
    createdAt: p.createdAt, rating: p.rating, reviewCount: p.reviewCount,
    card: p.card, specs: p.specs,
    // imageUrl and images stay empty: photos come from server/data/catalog.json (see db/catalog.js).
  };
}

async function main() {
  await connect();

  if (process.argv.includes("--reset")) {
    for (const model of SEEDED) await model.deleteMany({});
    for (const model of [Session, Cart, Order]) await model.deleteMany({}); // start truly clean
    await User.deleteMany({});
  } else {
    for (const model of SEEDED) {
      if (await model.exists({})) {
        throw new Error(`"${model.collection.name}" already has data. Run again with --reset to delete and replace it.`);
      }
    }
  }

  const categoryIds = await seedCategories();
  const brandIds = await seedBrands();
  const products = await Product.insertMany(catalog.products.map((p) => productDoc(p, brandIds, categoryIds)));
  await Banner.insertMany(catalog.banners.map(({ id, ...banner }) => ({ ...banner, sortOrder: id })));
  await ShippingRate.insertMany(catalog.rates);

  console.log(`[seed] Categories: ${categoryIds.size}, brands: ${brandIds.size}, products: ${products.length}`);
  await seedUsers();
  await disconnect();
}

main().catch((err) => {
  console.error("[seed] Failed:", err.message);
  process.exit(1);
});
