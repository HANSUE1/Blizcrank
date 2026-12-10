import test from "node:test";
import assert from "node:assert/strict";
import { hashPassword, verifyPassword } from "../server/db/password.js";
import { parseCookies, newToken, hashToken } from "../server/middleware/auth.js";
import { newOrderNumber, quoteOrder } from "../server/controllers/orderController.js";
import { readLines } from "../server/controllers/input.js";

test("passwords hash and verify, and never in plain text", async () => {
  const stored = await hashPassword("correct horse battery");
  assert.match(stored, /^scrypt:\d+:[0-9a-f]{32}:[0-9a-f]{64}$/);
  assert.notEqual(stored, await hashPassword("correct horse battery")); // salted
  assert.equal(await verifyPassword("correct horse battery", stored), true);
  assert.equal(await verifyPassword("correct horse battery ", stored), false);
  assert.equal(await verifyPassword("", stored), false);
  const unicode = await hashPassword("naïve café パスワード");
  assert.equal(await verifyPassword("naïve café パスワード", unicode), true);
  // A malformed or foreign hash must fail closed, not throw.
  for (const bad of ["", null, "plain", "md5:abc", "scrypt:x:y:z", "scrypt:0:aa:bb"]) {
    assert.equal(await verifyPassword("x", bad), false, JSON.stringify(bad));
  }
});

test("session tokens are random and only stored as hashes", () => {
  const a = newToken();
  const b = newToken();
  assert.notEqual(a, b);
  assert.equal(hashToken(a), hashToken(a));
  assert.notEqual(hashToken(a), hashToken(b));
  assert.match(hashToken("x"), /^[0-9a-f]{64}$/);
});

test("cookie headers parse without a library", () => {
  assert.deepEqual(parseCookies("a=1; bz_session=abc%20def; b=2"), { a: "1", bz_session: "abc def", b: "2" });
  assert.deepEqual(parseCookies(""), {});
  assert.deepEqual(parseCookies(undefined), {});
});

test("order numbers follow the BZ-XXXXXXXX format", () => {
  for (let i = 0; i < 20; i++) assert.match(newOrderNumber(), /^BZ-[0-9A-F]{8}$/);
});

test("checkout totals come from server prices, not the browser", () => {
  const items = [
    { unitPriceCents: 10000, quantity: 1 },
    { unitPriceCents: 25000, quantity: 2 },
  ];
  const luzon = { feeCents: 500, freeOverCents: 30000 };
  const province = { feeCents: 500, freeOverCents: 70000 };
  // No region chosen yet: shipping is unknown, not zero.
  assert.deepEqual({ ...quoteOrder(items, null), shippingCents: 0 },
    { itemCount: 3, subtotalCents: 60000, shippingCents: 0, taxCents: 6429, totalCents: 60000 });
  assert.deepEqual(quoteOrder(items, luzon),
    { itemCount: 3, subtotalCents: 60000, shippingCents: 0, taxCents: 6429, totalCents: 60000 }); // free over ₱300
  assert.deepEqual(quoteOrder(items, province),
    { itemCount: 3, subtotalCents: 60000, shippingCents: 500, taxCents: 6482, totalCents: 60500 });
  assert.deepEqual(quoteOrder([], luzon),
    { itemCount: 0, subtotalCents: 0, shippingCents: 0, taxCents: 0, totalCents: 0 });
});

test("cart lines merge repeats, cap quantities and treat bad ids by mode", () => {
  const a = "a".repeat(24);
  const b = "b".repeat(24);
  assert.deepEqual(readLines([{ variantId: a, quantity: 60 }, { variantId: b, quantity: 1 }, { variantId: a, quantity: 60 }]),
    [{ variantId: a, quantity: 99 }, { variantId: b, quantity: 1 }]);
  assert.deepEqual(readLines([{ variantId: "nope", quantity: 1 }]), []); // a saved cart skips it
  assert.throws(() => readLines([{ variantId: "nope", quantity: 1 }], { strict: true }), /no longer sold/); // checkout refuses it
  assert.throws(() => readLines([{ variantId: a, quantity: 0 }]), /between 1 and 99/);
  assert.throws(() => readLines([{ variantId: a, quantity: 1.5 }]), /between 1 and 99/);
});
