// Money and order totals, shared by the storefront's cart estimate, the server's checkout, the order email
// and the admin page, so a price or total never reads differently in two places.

// Centavos -> Philippine pesos: 14999500 -> "₱149,995", 3642 -> "₱36.42".
const PHP = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", trailingZeroDisplay: "stripIfInteger" });
export const money = (cents) => PHP.format((cents ?? 0) / 100);

// Shipping, total and the VAT inside it for a subtotal. rate: the region's shipping rate, or null when none is chosen
// (shippingCents is then null). Prices already include 12% VAT.
export function orderTotals(subtotalCents, lineCount, rate) {
  const free = rate?.freeOverCents != null && subtotalCents >= rate.freeOverCents;
  const shippingCents = !rate ? null : free || lineCount === 0 ? 0 : rate.feeCents;
  const totalCents = subtotalCents + (shippingCents ?? 0);
  return { shippingCents, totalCents, taxCents: Math.round((totalCents * 12) / 112) };
}
