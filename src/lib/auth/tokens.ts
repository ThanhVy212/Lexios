import { createHash, randomBytes } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";

/**
 * Access tokens are short-lived JWTs stored in an httpOnly cookie. Refresh
 * tokens are opaque random strings; only their hash is stored server-side, so
 * a leaked database can never be replayed against the API.
 */
const JWT_ISSUER = "lexio";
const JWT_AUDIENCE = "lexio-app";
const JWT_ALGORITHM = "HS256";
const MIN_SECRET_BYTES = 32;

/** Values that have appeared in examples or earlier versions of the project. */
const KNOWN_WEAK_SECRETS = new Set([
  "lexio-development-only-secret-change-me",
  "change-me",
  "secret",
  "development",
]);

let cachedSecret: string | null = null;
let cachedKey: Uint8Array | null = null;

function secretKey() {
  const raw = process.env.AUTH_JWT_SECRET?.trim();
  if (!raw) {
    throw new Error(
      "AUTH_JWT_SECRET is not configured. Set a random secret of at least 32 characters."
    );
  }
  if (KNOWN_WEAK_SECRETS.has(raw) || new TextEncoder().encode(raw).byteLength < MIN_SECRET_BYTES) {
    throw new Error("AUTH_JWT_SECRET is too weak. Use a random secret of at least 32 characters.");
  }

  if (cachedSecret !== raw || !cachedKey) {
    cachedSecret = raw;
    cachedKey = new TextEncoder().encode(raw);
  }
  return cachedKey;
}

function boundedNumber(value: string | undefined, fallback: number, max: number) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(parsed, max);
}

export const ACCESS_TTL_MINUTES = boundedNumber(process.env.AUTH_ACCESS_TTL_MINUTES, 15, 60);
export const REFRESH_TTL_DAYS = boundedNumber(process.env.AUTH_REFRESH_TTL_DAYS, 30, 90);

export interface AccessClaims {
  sub: string;
  email: string;
  name: string;
  role: "user" | "admin";
}

export async function signAccessToken(claims: AccessClaims) {
  return new SignJWT({
    email: claims.email,
    name: claims.name,
    role: claims.role,
    token_use: "access",
  })
    .setProtectedHeader({ alg: JWT_ALGORITHM, typ: "JWT" })
    .setSubject(claims.sub)
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TTL_MINUTES}m`)
    .sign(secretKey());
}

export async function verifyAccessToken(token: string): Promise<AccessClaims | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey(), {
      algorithms: [JWT_ALGORITHM],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      clockTolerance: 5,
    });
    if (!payload.sub || typeof payload.sub !== "string") return null;
    if (payload.token_use !== "access") return null;
    if (payload.role !== undefined && payload.role !== "admin" && payload.role !== "user") {
      return null;
    }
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
