import { models } from "../db/index.js";
import { fail, str, EMAIL_RE } from "./input.js";

const { NewsletterSubscriber } = models;

// Subscribing twice is not an error: the address is simply (re)activated.
export async function subscribe(req, res) {
  const email = str(req.body?.email).toLowerCase();
  if (!EMAIL_RE.test(email)) throw fail(400, "Enter a valid email address.");
  try {
    await NewsletterSubscriber.updateOne(
      { email },
      { $set: { isActive: true }, $setOnInsert: { subscribedAt: new Date() } },
      { upsert: true },
    );
  } catch (err) {
    if (err.code !== 11000) throw err; // two requests raced to insert the same address: it is subscribed
  }
  res.status(201).json({ ok: true });
}
