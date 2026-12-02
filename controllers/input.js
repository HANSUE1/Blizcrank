// Shared request checks for the controllers. Anything a request sends is untrusted until it passes one of these.

// An error the handler in server.js turns into a JSON response with this status.
export const fail = (status, message) => Object.assign(new Error(message), { status });

// A trimmed string of at most `max` characters, or "" for anything that is not a string.
export const str = (v, max = 254) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// A MongoDB ObjectId in hex. Checked before a lookup so a bad id is a 404, not a CastError.
export const isObjectId = (id) => /^[0-9a-f]{24}$/.test(String(id));
