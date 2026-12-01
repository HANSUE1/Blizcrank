import { models } from "../db/index.js";
import { hashPassword, verifyPassword } from "../db/password.js";
import { newToken, hashToken, setSessionCookie, clearSessionCookie, SESSION_COOKIE, parseCookies } from "../middleware/auth.js";

const { User, Session } = models;

const fail = (status, message) => Object.assign(new Error(message), { status });
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const str = (v, max = 254) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const passwordProblem = (pw) =>
  typeof pw !== "string" || pw.length < 8 ? "Password must be at least 8 characters." : null;

export function publicUser(user) {
  return {
    id: user._id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone,
    role: user.role,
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
  const user = await User.findOne({ email });
  const ok = user && (await verifyPassword(str(req.body?.password, 200), user.passwordHash));
  if (!ok) throw fail(401, "Wrong email or password.");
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

export async function updateProfile(req, res) {
  const user = await User.findById(req.user._id);
  user.set({
    firstName: str(req.body?.firstName, 100),
    lastName: str(req.body?.lastName, 100),
    phone: str(req.body?.phone, 30),
  });
  await user.save();
  res.json(publicUser(user));
}

export async function changePassword(req, res) {
  const user = await User.findById(req.user._id);
  if (!(await verifyPassword(str(req.body?.currentPassword, 200), user.passwordHash))) {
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
  const user = await User.findById(req.user._id);
  const address = { ...readAddress(req.body), isDefault: req.body?.isDefault === true || user.addresses.length === 0 };
  if (address.isDefault) user.addresses.forEach((a) => (a.isDefault = false));
  user.addresses.push(address);
  await user.save();
  res.status(201).json(publicUser(user));
}

export async function updateAddress(req, res) {
  const user = await User.findById(req.user._id);
  const address = user.addresses.id(req.params.id);
  if (!address) throw fail(404, "Address not found.");
  address.set(readAddress(req.body));
  if (req.body?.isDefault === true) user.addresses.forEach((a) => (a.isDefault = a.equals(address)));
  await user.save();
  res.json(publicUser(user));
}

export async function deleteAddress(req, res) {
  const user = await User.findById(req.user._id);
  const address = user.addresses.id(req.params.id);
  if (!address) throw fail(404, "Address not found.");
  const wasDefault = address.isDefault;
  address.deleteOne();
  if (wasDefault && user.addresses.length) user.addresses[0].isDefault = true;
  await user.save();
  res.json(publicUser(user));
}
