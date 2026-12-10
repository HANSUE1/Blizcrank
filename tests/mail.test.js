import test from "node:test";
import assert from "node:assert/strict";
import { orderConfirmationText, orderConfirmationHTML } from "../server/mail.js";

const order = {
  orderNumber: "BZ-1A2B3C4D", email: "ana@example.com", placedAt: "2026-12-10T04:00:00Z", itemCount: 3,
  items: [
    { productName: "Katana 15", variantName: "16GB / 512GB", quantity: 1, unitPriceCents: 5499500, lineTotalCents: 5499500 },
    { productName: "Pad <script>alert(1)</script>", variantName: "Standard", quantity: 2, unitPriceCents: 99900, lineTotalCents: 199800 },
  ],
  subtotalCents: 5699300, shippingCents: 0, taxCents: 610639, totalCents: 5699300,
  payments: [{ provider: "gcash" }],
  shippingAddress: { recipientName: "Ana Cruz", phone: "0917", line1: "1 Street", city: "Pasig", province: "NCR", postalCode: "1600", region: "Metro Manila" },
};

test("the order email lists the order, totals, payment and address in both versions", () => {
  const text = orderConfirmationText(order, { storeUrl: "https://shop.example" });
  const html = orderConfirmationHTML(order, { storeUrl: "https://shop.example" });
  for (const part of [text, html]) {
    assert.match(part, /BZ-1A2B3C4D/);
    assert.match(part, /Hi Ana/);
    assert.match(part, /₱56,993/); // total
    assert.match(part, /Free/); // shipping
    assert.match(part, /GCash/);
    assert.match(part, /1 Street/);
    assert.match(part, /16GB \/ 512GB/);
  }
  assert.doesNotMatch(text, /Standard/); // the default variant name is noise
  assert.match(html, /href="https:\/\/shop\.example\/shop#account"/);
});

test("the order email escapes what shoppers and admins typed", () => {
  const html = orderConfirmationHTML(order);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /Pad &lt;script&gt;/);
  assert.doesNotMatch(html, /View your order/); // no store link known, no button
});

test("cash on delivery says to pay the rider", () => {
  const cod = { ...order, payments: [{ provider: "cod" }] };
  assert.match(orderConfirmationText(cod), /Cash on delivery\. Pay the rider/);
});
