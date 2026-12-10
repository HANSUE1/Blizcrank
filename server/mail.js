import nodemailer from "nodemailer";
import { money } from "../public/js/pricing.js";
import { esc } from "../public/js/util.js";

// SMTP settings come from .env. Without SMTP_HOST no email is sent, so dev and tests run without a mail server.
const { SMTP_HOST, SMTP_PORT = "587", SMTP_USER, SMTP_PASS, MAIL_FROM } = process.env;
const transport = SMTP_HOST && nodemailer.createTransport({
  host: SMTP_HOST,
  port: Number(SMTP_PORT),
  secure: SMTP_PORT === "465", // 465 = TLS from the start; 587 upgrades with STARTTLS
  auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
});

// ---- what the email says, shared by the HTML and plain-text versions -------------------------

const PAYMENT = {
  cod: ["Cash on delivery", "Pay the rider in cash when your order arrives."],
  gcash: ["GCash", "Pay with GCash using your order number as the reference. The QR code is under Order history in your account."],
};

const firstName = (order) => (order.shippingAddress?.recipientName ?? "").trim().split(/\s+/)[0] || "there";
const variantOf = (i) => (i.variantName && i.variantName !== "Standard" ? i.variantName : "");
const addressLines = (a) => [
  a.recipientName,
  a.line1,
  [a.barangay, a.city].filter(Boolean).join(", "),
  [a.province, a.postalCode].filter(Boolean).join(" "),
  a.region,
  a.phone,
].filter(Boolean);
const placedOn = (order) => new Date(order.placedAt ?? Date.now())
  .toLocaleDateString("en-PH", { month: "long", day: "numeric", year: "numeric", timeZone: "Asia/Manila" });
const shippingText = (order) => (order.shippingCents ? money(order.shippingCents) : "Free");

// storeUrl: where "View your order" points, e.g. https://shop.example.com
export function orderConfirmationText(order, { storeUrl = "" } = {}) {
  const [payLabel, payNote] = PAYMENT[order.payments?.[0]?.provider] ?? PAYMENT.cod;
  return [
    `Hi ${firstName(order)},`,
    ``,
    `Thank you for your order. We have received it and are getting it ready to ship.`,
    ``,
    `Order number: ${order.orderNumber}`,
    `Placed:       ${placedOn(order)}`,
    ``,
    ...order.items.map((i) => `${i.quantity} x ${i.productName}${variantOf(i) ? ` (${variantOf(i)})` : ""}  ${money(i.lineTotalCents)}`),
    ``,
    `Subtotal: ${money(order.subtotalCents)}`,
    `Shipping: ${shippingText(order)}`,
    `Total:    ${money(order.totalCents)} (includes ${money(order.taxCents)} VAT)`,
    ``,
    `Payment: ${payLabel}. ${payNote}`,
    ``,
    `Ship to:`,
    ...addressLines(order.shippingAddress),
    ``,
    `Track your order: sign in with this email address and open Order history${storeUrl ? ` at ${storeUrl}/shop#account` : ""}.`,
    ``,
    `Blitzcrank`,
  ].join("\n");
}

// Email HTML: tables and inline styles, because most mail apps ignore <style> blocks and modern layout.
// Every value from the order goes through esc().
export function orderConfirmationHTML(order, { storeUrl = "" } = {}) {
  const [payLabel, payNote] = PAYMENT[order.payments?.[0]?.provider] ?? PAYMENT.cod;
  const font = "font-family:'Segoe UI',Helvetica,Arial,sans-serif;";
  const muted = "color:#5b6478;";
  const row = (label, value, strong = false) => `
    <tr>
      <td style="${font}padding:4px 0;font-size:15px;${strong ? "color:#0e1627;font-weight:700;font-size:17px;" : muted}">${label}</td>
      <td align="right" style="${font}padding:4px 0;font-size:15px;color:#0e1627;${strong ? "font-weight:700;font-size:17px;" : ""}">${value}</td>
    </tr>`;
  const items = order.items.map((i) => `
    <tr>
      <td style="${font}padding:12px 16px 12px 0;border-bottom:1px solid #e6e9f0;font-size:15px;color:#0e1627;">
        <strong>${esc(i.productName)}</strong>
        ${variantOf(i) ? `<br><span style="${muted}font-size:14px;">${esc(variantOf(i))}</span>` : ""}
        <br><span style="${muted}font-size:14px;">Qty ${i.quantity} × ${money(i.unitPriceCents)}</span>
      </td>
      <td align="right" valign="top" style="${font}padding:12px 0;border-bottom:1px solid #e6e9f0;font-size:15px;color:#0e1627;white-space:nowrap;">${money(i.lineTotalCents)}</td>
    </tr>`).join("");
  const button = storeUrl ? `
    <tr><td style="padding:8px 32px 28px;">
      <a href="${esc(storeUrl)}/shop#account" style="${font}display:inline-block;background:#e0a93f;color:#17110a;font-weight:700;font-size:16px;text-decoration:none;padding:13px 26px;border-radius:8px;">View your order</a>
    </td></tr>` : "";

  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>Order ${esc(order.orderNumber)} confirmed</title></head>
<body style="margin:0;padding:0;background:#eef1f6;">
  <div style="display:none;max-height:0;overflow:hidden;">Order ${esc(order.orderNumber)}: ${order.itemCount ?? order.items.length} item(s), ${money(order.totalCents)}. ${esc(payNote)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f6;">
    <tr><td align="center" style="padding:24px 12px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;">
        <tr><td style="background:#080d19;padding:22px 32px;">
          <span style="${font}font-size:22px;font-weight:700;color:#e0a93f;letter-spacing:-0.3px;">blitzcrank</span>
        </td></tr>

        <tr><td style="padding:32px 32px 8px;">
          <p style="${font}margin:0 0 8px;font-size:15px;${muted}">Hi ${esc(firstName(order))},</p>
          <h1 style="${font}margin:0 0 12px;font-size:26px;line-height:1.25;color:#0e1627;">Thanks, your order is in.</h1>
          <p style="${font}margin:0;font-size:16px;line-height:1.5;color:#33405a;">We have received it and are getting it ready to ship.</p>
        </td></tr>

        <tr><td style="padding:20px 32px 4px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f7fa;border-radius:8px;">
            <tr>
              <td style="${font}padding:14px 18px;font-size:13px;${muted}">Order number<br><strong style="font-size:18px;color:#0e1627;letter-spacing:0.5px;white-space:nowrap;">${esc(order.orderNumber)}</strong></td>
              <td align="right" style="${font}padding:14px 18px;font-size:13px;${muted}">Placed<br><strong style="font-size:15px;color:#0e1627;white-space:nowrap;">${placedOn(order)}</strong></td>
            </tr>
          </table>
        </td></tr>

        <tr><td style="padding:16px 32px 0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${items}</table>
        </td></tr>

        <tr><td style="padding:12px 32px 20px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            ${row("Subtotal", money(order.subtotalCents))}
            ${row("Shipping", shippingText(order))}
            ${row("Total", money(order.totalCents), true)}
            <tr><td colspan="2" align="right" style="${font}padding-top:2px;font-size:13px;${muted}">Includes ${money(order.taxCents)} VAT</td></tr>
          </table>
        </td></tr>

        <tr><td style="padding:0 32px 24px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e6e9f0;border-radius:8px;">
            <tr>
              <td valign="top" width="50%" style="${font}padding:16px 18px;font-size:14px;line-height:1.5;color:#33405a;">
                <strong style="color:#0e1627;font-size:13px;text-transform:uppercase;letter-spacing:0.6px;">Payment</strong><br>
                ${payLabel}<br><span style="${muted}">${esc(payNote)}</span>
              </td>
              <td valign="top" width="50%" style="${font}padding:16px 18px;font-size:14px;line-height:1.5;color:#33405a;border-left:1px solid #e6e9f0;">
                <strong style="color:#0e1627;font-size:13px;text-transform:uppercase;letter-spacing:0.6px;">Ship to</strong><br>
                ${addressLines(order.shippingAddress).map(esc).join("<br>")}
              </td>
            </tr>
          </table>
        </td></tr>
        ${button}
        <tr><td style="background:#f6f7fa;padding:18px 32px;">
          <p style="${font}margin:0;font-size:13px;line-height:1.5;${muted}">To track this order, sign in with ${esc(order.email)} and open Order history. Every unit is brand new with official local warranty.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

// Never throws: a failed email must not fail the checkout that triggered it.
export async function sendOrderConfirmation(order, options = {}) {
  if (!transport) return console.warn(`SMTP not configured: no confirmation email for ${order.orderNumber}`);
  try {
    await transport.sendMail({
      from: MAIL_FROM || SMTP_USER,
      to: order.email,
      subject: `Order ${order.orderNumber} confirmed · ${money(order.totalCents)}`,
      text: orderConfirmationText(order, options),
      html: orderConfirmationHTML(order, options),
    });
  } catch (err) {
    console.error(`Confirmation email for ${order.orderNumber} failed:`, err.message);
  }
}
