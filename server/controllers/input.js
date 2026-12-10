// Shared request checks for the controllers. Anything a request sends is untrusted until it passes one of these.

// An error the handler in server.js turns into a JSON response with this status.
export const fail = (status, message) => Object.assign(new Error(message), { status });

// A trimmed string of at most `max` characters, or "" for anything that is not a string.
export const str = (v, max = 254) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// A MongoDB ObjectId in hex. Checked before a lookup so a bad id is a 404, not a CastError.
export const isObjectId = (id) => /^[0-9a-f]{24}$/.test(String(id));

export const MAX_QTY = 99;

// Cart lines as [{ variantId, quantity }], the same variant sent twice merged (capped at MAX_QTY).
// strict: an id that is not a database id is refused (checkout); otherwise it is skipped (a saved cart).
export function readLines(items, { strict = false } = {}) {
  const merged = new Map();
  for (const i of items) {
    const variantId = String(i?.variantId ?? "");
    const quantity = Number(i?.quantity);
    if (!isObjectId(variantId)) {
      if (strict) throw fail(400, "Your cart contains an item that is no longer sold.");
      continue;
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QTY) throw fail(400, `Quantity must be between 1 and ${MAX_QTY}.`);
    merged.set(variantId, Math.min(MAX_QTY, (merged.get(variantId) ?? 0) + quantity));
  }
  return [...merged].map(([variantId, quantity]) => ({ variantId, quantity }));
}

// Product photos: an upload ("/media/<id>"), a storefront image path, or an http(s) URL. Anything else, such as
// a "javascript:" link, is refused, because the storefront puts these in links as well as <img> tags.
export const isImageUrl = (url) => /^(\/(?!\/)|images\/|https?:\/\/)/i.test(url);
