import { models } from "../db/index.js";
import { fail, str, EMAIL_RE, isObjectId } from "./input.js";
import { hashPassword, verifyPassword } from "../db/password.js";
import { newToken, hashToken, setSessionCookie, clearSessionCookie, SESSION_COOKIE, parseCookies } from "../middleware/auth.js";

const { User, Session } = models;

// Passwords are used exactly as typed: never trimmed, so spaces at either end still count.
const MAX_PASSWORD = 200;
const pw = (v) => (typeof v === "string" && v.length <= MAX_PASSWORD ? v : "");
const passwordProblem = (p) =>
  typeof p !== "string" || p.length < 8 ? "Password must be at least 8 characters."
  : p.length > MAX_PASSWORD ? `Password must be at most ${MAX_PASSWORD} characters.` : null;

// Compared against when the email is unknown, so a wrong email takes as long as a wrong password.
const DUMMY_HASH = hashPassword("not-a-real-password");

// ---- brute-force limit ---------------------------------------------------------
// shortcut: kept in memory, so it resets on restart and is per process; move it to MongoDB if the app runs on several servers.
const FAIL_WINDOW = 15 * 60e3;
const MAX_FAILS = 10;
const fails = new Map(); // "ip|email" -> { count, since }

function failsFor(key, now = Date.now()) {
  const f = fails.get(key);
  if (f && now - f.since > FAIL_WINDOW) fails.delete(key);
  return fails.get(key)?.count ?? 0;
}

function noteFail(key, now = Date.now()) {
  if (fails.size > 10000) for (const [k, f] of fails) if (now - f.since > FAIL_WINDOW) fails.delete(k);
  if (failsFor(key, now)) fails.get(key).count++;
  else fails.set(key, { count: 1, since: now });
}

function publicUser(user) {
  return {
    id: user._id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone,
    role: user.role,
    isSuperAdmin: Boolean(user.isSuperAdmin),
    addresses: user.addresses ?? [],
    createdAt: user.createdAt,
  };
}

async function startSession(res, user) {
  const token = newToken();
  await Session.create({ userId: user._id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 7 * 86400e3) });
  setSessionCookie(res, token);
}

async function endSession(req, res) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (token) await Session.deleteOne({ tokenHash: hashToken(token) }).catch(() => {});
  clearSessionCookie(res);
}

// ---- register / login / logout ---------------------------------------------------

export async function register(req, res) {
  const email = str(req.body?.email).toLowerCase();
  const password = req.body?.password;
  if (!EMAIL_RE.test(email)) throw fail(400, "Enter a valid email address.");
  const problem = passwordProblem(password);
  if (problem) throw fail(400, problem);

  const user = new User({
    email,
    passwordHash: await hashPassword(password),
    firstName: str(req.body?.firstName, 100),
    lastName: str(req.body?.lastName, 100),
  });
  await user.save(); // duplicate email -> E11000 -> 409 in server.js
  await startSession(res, user);
  res.status(201).json(publicUser(user));
}

export async function login(req, res) {
  const email = str(req.body?.email).toLowerCase();
  const key = `${req.ip}|${email}`;
  if (failsFor(key) >= MAX_FAILS) throw fail(429, "Too many failed sign-ins. Wait 15 minutes and try again.");
  const user = await User.findOne({ email });
  const ok = await verifyPassword(pw(req.body?.password), user?.passwordHash ?? (await DUMMY_HASH));
  if (!user || !ok) {
    noteFail(key);
    throw fail(401, "Wrong email or password.");
  }
  fails.delete(key);
  await startSession(res, user);
  res.json(publicUser(user));
}

export async function logout(req, res) {
  await endSession(req, res);
  res.json({ ok: true });
}

export async function me(req, res) {
  if (!req.user) throw fail(401, "Please sign in.");
  res.json(publicUser(req.user));
}

// ---- profile -----------------------------------------------------------------------

// The signed-in account as a document to edit; 401 when it was deleted mid-session.
async function currentUser(req) {
  const user = await User.findById(req.user._id);
  if (!user) throw fail(401, "Please sign in.");
  return user;
}

export async function updateProfile(req, res) {
  const user = await currentUser(req);
  // PATCH: only the fields sent change, so a partial update never blanks the others.
  for (const [key, max] of [["firstName", 100], ["lastName", 100], ["phone", 30]]) {
    if (req.body?.[key] !== undefined) user.set(key, str(req.body[key], max));
  }
  await user.save();
  res.json(publicUser(user));
}

export async function changePassword(req, res) {
  const user = await currentUser(req);
  if (!(await verifyPassword(pw(req.body?.currentPassword), user.passwordHash))) {
    throw fail(400, "Your current password is wrong.");
  }
  const problem = passwordProblem(req.body?.newPassword);
  if (problem) throw fail(400, problem);
  user.passwordHash = await hashPassword(req.body.newPassword);
  await user.save();
  await Session.deleteMany({ userId: user._id }); // sign out everywhere else
  await startSession(res, user);
  res.json({ ok: true });
}

// ---- addresses (embedded in the user document) --------------------------------------

const ADDRESS_FIELDS = ["label", "recipientName", "phone", "line1", "barangay", "city", "province", "postalCode", "region"];

function readAddress(body = {}) {
  const a = {};
  for (const key of ADDRESS_FIELDS) a[key] = str(body?.[key], 200);
  if (!a.recipientName || !a.line1 || !a.city || !a.province || !a.postalCode || !a.region) {
    throw fail(400, "Name, street, city, province, postal code and region are required.");
  }
  return a;
}

export async function addAddress(req, res) {
  const user = await currentUser(req);
  const address = { ...readAddress(req.body), isDefault: req.body?.isDefault === true || user.addresses.length === 0 };
  if (address.isDefault) user.addresses.forEach((a) => (a.isDefault = false));
  user.addresses.push(address);
  await user.save();
  res.status(201).json(publicUser(user));
}

export async function updateAddress(req, res) {
  const user = await currentUser(req);
  const address = isObjectId(req.params.id) ? user.addresses.id(req.params.id) : null;
  if (!address) throw fail(404, "Address not found.");
  address.set(readAddress(req.body));
  if (req.body?.isDefault === true) user.addresses.forEach((a) => (a.isDefault = a.equals(address)));
  await user.save();
  res.json(publicUser(user));
}

export async function deleteAddress(req, res) {
  const user = await currentUser(req);
  const address = isObjectId(req.params.id) ? user.addresses.id(req.params.id) : null;
  if (!address) throw fail(404, "Address not found.");
  const wasDefault = address.isDefault;
  address.deleteOne();
  if (wasDefault && user.addresses.length) user.addresses[0].isDefault = true;
  await user.save();
  res.json(publicUser(user));
}
