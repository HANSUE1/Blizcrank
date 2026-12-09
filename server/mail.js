import nodemailer from "nodemailer";

// SMTP settings come from .env. Without SMTP_HOST no email is sent, so dev and tests run without a mail server.
const { SMTP_HOST, SMTP_PORT = "587", SMTP_USER, SMTP_PASS, MAIL_FROM } = process.env;
const transport = SMTP_HOST && nodemailer.createTransport({
  host: SMTP_HOST,
  port: Number(SMTP_PORT),
  secure: SMTP_PORT === "465", // 465 = TLS from the start; 587 upgrades with STARTTLS
  auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
});

const peso = (cents) => new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(cents / 100);

export function orderConfirmationText(order) {
  const a = order.shippingAddress;
  return [
    `Thank you for your order. We have received it and will let you know when it ships.`,
    ``,
    `Order number: ${order.orderNumber}`,
    ``,
    ...order.items.map((i) => `${i.quantity} x ${i.productName} (${i.variantName})  ${peso(i.lineTotalCents)}`),
    ``,
    `Subtotal: ${peso(order.subtotalCents)}`,
    `Shipping: ${peso(order.shippingCents)}`,
    `Total:    ${peso(order.totalCents)} (VAT included: ${peso(order.taxCents)})`,
    `Payment:  ${order.payments[0]?.provider === "cod" ? "Cash on delivery" : "GCash"}`,
    ``,
    `Ship to:`,
    a.recipientName,
    [a.line1, a.barangay, a.city, a.province, a.postalCode].filter(Boolean).join(", "),
    a.phone,
    ``,
    `Track your order with the order number and this email address on our store.`,
  ].join("\n");
}

// Never throws: a failed email must not fail the checkout that triggered it.
export async function sendOrderConfirmation(order) {
  if (!transport) return console.warn(`SMTP not configured: no confirmation email for ${order.orderNumber}`);
  try {
    await transport.sendMail({
      from: MAIL_FROM || SMTP_USER,
      to: order.email,
      subject: `Order ${order.orderNumber} confirmed`,
      text: orderConfirmationText(order),
    });
  } catch (err) {
    console.error(`Confirmation email for ${order.orderNumber} failed:`, err.message);
  }
}
