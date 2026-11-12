import bcrypt from "bcryptjs";

/** Cost 12 is the modern default: slow enough for hashing, fine for logins. */
const ROUNDS = 12;

export function hashPassword(password: string) {
  return bcrypt.hash(password, ROUNDS);
}

export function verifyPassword(password: string, hash: string) {
  if (!hash) return Promise.resolve(false);
  return bcrypt.compare(password, hash);
}
