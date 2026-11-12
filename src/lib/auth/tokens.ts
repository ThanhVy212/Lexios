import { createHash, randomBytes } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";

/**
 * Access tokens are short-lived JWTs stored in an httpOnly cookie. Refresh
 * tokens are opaque random strings; only their hash is stored server-side, so
 * a leaked database can never be replayed against the API.
 */
const DEV_SECRET = "lexio-development-only-secret-change-me";

function secretKey() {
  return new TextEncoder().encode(process.env.AUTH_JWT_SECRET || DEV_SECRET);
}

function positiveNumber(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export const ACCESS_TTL_MINUTES = positiveNumber(process.env.AUTH_ACCESS_TTL_MINUTES, 15);
export const REFRESH_TTL_DAYS = positiveNumber(process.env.AUTH_REFRESH_TTL_DAYS, 30);

export interface AccessClaims {
  sub: string;
  email: string;
  name: string;
  role: "user" | "admin";
}

export async function signAccessToken(claims: AccessClaims) {
  return new SignJWT({ email: claims.email, name: claims.name, role: claims.role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(claims.sub)
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TTL_MINUTES}m`)
    .sign(secretKey());
}

export async function verifyAccessToken(token: string): Promise<AccessClaims | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ["HS256"] });
    if (!payload.sub) return null;
    return {
      sub: payload.sub,
      email: typeof payload.email === "string" ? payload.email : "",
      name: typeof payload.name === "string" ? payload.name : "",
      role: payload.role === "admin" ? "admin" : "user",
    };
  } catch {
    return null;
  }
}

export function hashRefreshToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function createRefreshToken() {
  const token = randomBytes(48).toString("base64url");
  return { token, hash: hashRefreshToken(token) };
}

export function refreshExpiry() {
  return new Date(Date.now() + REFRESH_TTL_DAYS * 86_400_000);
}
