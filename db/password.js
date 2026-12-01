import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

// Password hashing with Node's built-in scrypt — no native dependencies.
// Stored format: scrypt:<N>:<salt-hex>:<hash-hex>

const SCRYPT = promisify(scrypt);
const N = 16384; // scrypt cost (CPU/memory)
const KEYLEN = 32;

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await SCRYPT(password.normalize("NFKC"), salt, KEYLEN, { N });
  return `scrypt:${N}:${salt.toString("hex")}:${hash.toString("hex")}`;
}

export async function verifyPassword(password, stored) {
  const parts = String(stored || "").split(":");
  if (parts.length !== 4 || parts[0] !== "scrypt") return false;
  const n = Number(parts[1]);
  const salt = Buffer.from(parts[2], "hex");
  const expected = Buffer.from(parts[3], "hex");
  if (!Number.isInteger(n) || n <= 0 || salt.length === 0 || expected.length === 0) return false;
  const hash = await SCRYPT(password.normalize("NFKC"), salt, expected.length, { N: n });
  return hash.length === expected.length && timingSafeEqual(hash, expected);
}
