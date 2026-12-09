import { models } from "../db/index.js";
import { fail, str, EMAIL_RE, isObjectId } from "./input.js";

const { User, Session, Cart } = models;

const ROLES = new Set(["customer", "admin", "student"]);

const listProjection = { passwordHash: 0 };

// Admins never need a password hash, so it is never sent.
function withoutHash(user) {
  const { passwordHash, ...rest } = user.toObject({ virtuals: true });
  return rest;
}

// Admin accounts, and admin access itself, answer to the superadmin only.
function guardAdmins(req, user, nextRole) {
  if (req.user.isSuperAdmin) return;
  if (user.role === "admin") throw fail(403, "Only the superadmin can change or delete admin accounts.");
  if (nextRole === "admin") throw fail(403, "Only the superadmin can grant admin access.");
}

async function findUser(id) {
  const user = isObjectId(id) ? await User.findById(id) : null;
  if (!user) throw fail(404, "User not found.");
  return user;
}

// READ all
export async function listUsers(req, res) {
  const q = str(req.query.q, 100);
  const filter = {};
  if (q) {
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ email: re }, { firstName: re }, { lastName: re }];
  }
  const users = await User.find(filter, listProjection).sort({ createdAt: -1 }).limit(500).lean();
  res.json(users);
}

// READ one
export async function getUser(req, res) {
  const user = await findUser(req.params.id);
  res.json(withoutHash(user));
}

// UPDATE
export async function updateUser(req, res) {
  const user = await findUser(req.params.id);
  const body = req.body ?? {};
  const patch = {};
  guardAdmins(req, user, body.role);

  if (body.firstName !== undefined) patch.firstName = str(body.firstName, 100);
  if (body.lastName !== undefined) patch.lastName = str(body.lastName, 100);
  if (body.phone !== undefined) patch.phone = str(body.phone, 30);
  if (body.email !== undefined) {
    const email = str(body.email).toLowerCase();
    if (!EMAIL_RE.test(email)) throw fail(400, "Enter a valid email address.");
    patch.email = email;
  }
  if (body.role !== undefined) {
    if (!ROLES.has(body.role)) throw fail(400, "Role must be customer, admin or student.");
    if (body.role !== user.role) {
      if (String(user._id) === String(req.user._id)) throw fail(400, "You cannot change your own role.");
      const admins = await User.countDocuments({ role: "admin" });
      if (user.role === "admin" && admins <= 1) throw fail(400, "The store needs at least one other admin.");
      patch.role = body.role;
    }
  }
  user.set(patch);
  await user.save(); // duplicate email -> E11000 -> 409
  // A demoted or promoted user re-authenticates with their new powers; only once the new role is saved.
  if (patch.role) await Session.deleteMany({ userId: user._id });
  res.json(withoutHash(user));
}

// DELETE
export async function deleteUser(req, res) {
  const user = await findUser(req.params.id);
  if (String(user._id) === String(req.user._id)) throw fail(400, "You cannot delete your own account.");
  guardAdmins(req, user);
  if (user.role === "admin" && (await User.countDocuments({ role: "admin" })) <= 1) {
    throw fail(400, "The store needs at least one admin.");
  }
  await Session.deleteMany({ userId: user._id });
  await Cart.deleteMany({ userId: user._id }); // their saved cart goes with them; orders stay in the records
  await user.deleteOne();
  res.status(204).end();
}
