# Blitzcrank — Gaming Gear Store

A storefront for gaming laptops, PC components, peripherals and consoles. Built on the
MERN stack: MongoDB Atlas, an Express API, a React admin page and Node.js. The storefront is plain
JavaScript and reads the catalog from the API; product photos and look text come from `server/data/catalog.json`.
Accounts, orders and the catalog live in MongoDB. Each signed-in account has its own cart and wishlist, saved on the server (`GET /api/auth/me/saved`, `PUT /api/auth/me/cart`, `PUT /api/auth/me/wishlist`); a guest's stay in `localStorage` and move into the account at sign-in.

## Run it

1. Create `.env` in the folder **above** this one, so no static file server can expose it. Without it the app uses a local MongoDB at `mongodb://127.0.0.1:27017/blitzcrank`.

   ```
   MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>/blitzcrank
   ```

   Optional, to email the shopper an order confirmation at checkout. Without `SMTP_HOST` no email is sent and the server logs a warning.

   ```
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=587
   SMTP_USER=you@gmail.com
   SMTP_PASS=<app password>
   MAIL_FROM="Blitzcrank <you@gmail.com>"
   STORE_URL=https://your-store.example   # optional: the email's "View your order" link; defaults to the address the shopper ordered from
   ```

   The confirmation is an HTML email with a plain-text copy: order number, items, totals with VAT, payment instructions (cash on delivery or GCash) and the shipping address.

2. Install and start:

   ```bash
   npm install
   npm run dev
   ```

   `npm run dev` builds the admin page first. Use `npm start` to skip the build, and `npm test` to run the tests.

3. Optional, for a new empty database: fill it with the sample catalog.

   ```bash
   npm run seed
   ```

   It stops if the database already has data. `npm run seed -- --reset` deletes the products, categories, brands,
   banners, shipping rates, users, carts and orders first, then seeds the demo accounts below.

4. Sign in with a demo account:

   | Account | Email | Password | Can do |
   |---------|-------|----------|--------|
   | Admin | `admin@blitzcrank.test` | `admin12345` | Manage products, orders and users at `/admin/` |
   | Customer | `customer@blitzcrank.test` | `customer12345` | Shop, checkout, track orders |

   Change these passwords before going live.

Then open http://localhost:3000 for the landing page, http://localhost:3000/shop for the store, or http://localhost:3000/admin/ to manage the shop. A static file server alone will not work, because the page
loads its catalog from `/api/catalog`.

## Project layout

```
public/                 the storefront, served as-is (nothing else is public)
  index.html            the landing page at / (landing.css, js/landing.js); old /#product=… links forward to /shop
  shop.html             the store, served at /shop
  styles.css            the store's styles
  images/               product photos
  js/main.js            entry point: loads catalog, wires links, search, filters, header counters
  js/store.js           shared state (products, cart, wishlist, session) + client-side actions
  js/home.js            nav + mega menus, hero specimen, category list, brands, newsletter
  js/cards.js           product cards, rails, catalog grid filtering/sorting
  js/product.js         product quick view (variants, stock, specs)
  js/cart.js            cart drawer, shipping estimate, checkout (order stored on the server)
  js/account.js         sign in/register, profile, addresses, order history and tracking
  js/pricing.js         money format and shipping/VAT totals, shared by the cart, checkout, order email and admin
  js/art.js, util.js    product line art and icons (art.js is shared with the server); formatting/dialog helpers

server/                 the Express API (never served to browsers)
  server.js             app: storefront files, admin page, API routes, error handling; starts the server
  routes/               routers: /api/catalog, /api/products, /api/auth, /api/orders, /api/users, /media
  controllers/          read and write MongoDB through the models
  middleware/           session cookies + requireAuth / requireAdmin guards
  db/                   connection, models, password hashing, catalog shaping, seed script
  data/catalog.json     seed data, plus photos, look text and variant ids the database does not hold yet

admin/                  React admin page (src/, built with Vite into admin/dist)
tests/                  server, storefront and auth/order tests (`npm test`)
SCHEMA.md               the MongoDB collections
```

## What works

- Register and sign in (email + password, scrypt hashes, HttpOnly session cookies)
- Customer accounts: profile, password change, saved addresses, order history
- Checkout for signed-in customers only; orders show under Order history
- Server-validated checkout: prices, shipping and stock are recomputed on the server; placing an order reserves stock, cancelling restores it
- Admin panel with three screens: Orders (opens first, grouped by what to do next), Products and Customers and staff
- An overview on the admin page: takings per day or week (collected and still to collect), units sold by category, and each figure against the previous span (7 days, 30 days or 12 weeks, Manila time)
- Create, read, update and delete products on the admin page (saved to MongoDB)
- Order management: tabs for to fulfil, shipped, delivered and closed, change order/payment/shipment status, add carrier and tracking, delete orders
- User management: search, change roles, delete accounts (self-deletion and losing the last admin are blocked)
- Browse the full product catalog, categories and brands
- Search, filter and sort products client-side
- Product quick view with variants, specs and stock
- Shopping cart with quantity management (saved to the account when signed in, `localStorage` for guests)
- Wishlist (saved to the account when signed in, `localStorage` for guests)
- Shipping region selection and cost estimation
- Newsletter sign-up, stored once per address
- Homepage sections fade in as they scroll into view and out as they leave; dialogs and drawers fade in and out (all motion is off when the system asks for reduced motion)
- Sign-in lockout: 10 failed attempts from one IP for one email locks it for 15 minutes

### API surface

| Route | Who | What |
|-------|-----|------|
| `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` | public | accounts |
| `PATCH /api/auth/me`, `PUT /api/auth/me/password`, `POST/PATCH/DELETE /api/auth/me/addresses` | signed in | profile self-service |
| `POST /api/orders` | customer | checkout (sign-in required) |
| `GET /api/orders/mine`, `GET /api/orders/:id` | owner | order history and detail |
| `GET /api/orders`, `PATCH /api/orders/:id`, `DELETE /api/orders/:id` | admin | order management |
| `GET /api/orders/stats?days=30` (7, 30 or 84) | admin | figures for the admin overview |
| `GET /api/products`, `GET /api/products/:id` | public | catalog data |
| `POST/PUT/DELETE /api/products...` | admin | product CRUD |
| `GET/PATCH/DELETE /api/users...` | admin | user management |
| `GET /api/catalog` | public | storefront catalog |
| `POST /api/newsletter` | public | newsletter sign-up |

## Not built yet

- Real payment processing (GCash shows a mock QR)
- Coupons

### Tests

`npm test` runs the storefront unit tests and the checkout integration tests. The integration tests need a local MongoDB at `mongodb://127.0.0.1:27017` (or `TEST_MONGODB_URI`); they use and drop the `blitzcrank_test_checkout` database, never Atlas, and are skipped when no database is reachable.
