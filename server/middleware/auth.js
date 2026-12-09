import { randomBytes, createHash } from "node:crypto";

// Session cookie helpers + guards. The cookie is HttpOnly, SameSite=Lax and
// holds an opaque random token; only its hash is stored server-side.

export const SESSION_COOKIE = "bz_session";
const MAX_AGE = 7 * 24 * 60 * 60; // seconds

export const newToken = () => randomBytes(32).toString("base64url");
export const hashToken = (token) => createHash("sha256").update(token).digest("hex");

export function parseCookies(header = "") {
  const out = {};
  for (const part of String(header).split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const raw = part.slice(eq + 1).trim();
    try { out[part.slice(0, eq).trim()] = decodeURIComponent(raw); } catch { out[part.slice(0, eq).trim()] = raw; } // a stray "%" must not throw
  }
  return out;
}

export function setSessionCookie(res, token) {
  res.append(
    "Set-Cookie",
    `${SESSION_COOKIE}=${token}; HttpOnly; Path=/; Max-Age=${MAX_AGE}; SameSite=Lax` +
      (process.env.NODE_ENV === "production" ? "; Secure" : "")
  );
}

export function clearSessionCookie(res) {
  res.append("Set-Cookie", `${SESSION_COOKIE}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax`);
}

// Load req.user from the session cookie, or leave it null. Never fails.
export function attachUser(models) {
  return async (req, _res, next) => {
    req.user = null;
    try {
      const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
      if (!token) return next();
      const session = await models.Session.findOne({ tokenHash: hashToken(token), expiresAt: { $gt: new Date() } })
        .populate({ path: "userId", select: "-passwordHash" })
        .lean();
      const user = session?.userId;
      if (user) req.user = user;
    } catch {
      // A bad cookie or DB hiccup must not break browsing.
    }
    next();
  };
}

export function requireAuth(req, res, next) {
  if (req.user) return next();
  res.status(401).json({ error: "Please sign in." });
}

export function requireAdmin(req, res, next) {
  if (req.user?.role === "admin") return next();
  res.status(req.user ? 403 : 401).json({ error: req.user ? "Admins only." : "Please sign in." });
}
