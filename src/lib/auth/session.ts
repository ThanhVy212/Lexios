import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { connectDB, isDbConfigured } from "@/lib/db";
import { RefreshSessionModel } from "@/lib/models/RefreshSession";
import { UserModel } from "@/lib/models/User";
import {
  ACCESS_TTL_MINUTES,
  REFRESH_TTL_DAYS,
  createRefreshToken,
  hashRefreshToken,
  refreshExpiry,
  signAccessToken,
  verifyAccessToken,
} from "@/lib/auth/tokens";
import { DEFAULT_SETTINGS, type AppSettings, type AuthUser } from "@/lib/types";
import { normalizeVoiceId } from "@/lib/voices";

export const ACCESS_COOKIE = "lexio_access";
export const REFRESH_COOKIE = "lexio_refresh";
export const OAUTH_STATE_COOKIE = "lexio_oauth_state";

/** Structural shape of a lean user document (avoids leaking passwordHash). */
export interface StoredUser {
  _id: { toString(): string };
  email: string;
  name?: string;
  avatar?: string;
  provider?: string;
  role?: string;
  settings?: Partial<AppSettings> | null;
  createdAt?: Date;
}

export interface SessionTokens {
  accessToken: string;
  refreshToken: string;
}

export function toAuthUser(user: StoredUser): AuthUser {
  const settings = { ...DEFAULT_SETTINGS, ...(user.settings ?? {}) };
  // Older accounts stored the previous library voices (or no voice at all).
  // Map them to the closest premade voice so the picker still shows a match.
  settings.voice =
    normalizeVoiceId(user.settings?.voice) ?? (settings.accent === "uk" ? "daniel" : "roger");
  return {
    id: user._id.toString(),
    email: user.email,
    name: user.name?.trim() || user.email.split("@")[0],
    avatar: user.avatar ?? "",
    provider: user.provider === "google" ? "google" : "local",
    role: user.role === "admin" ? "admin" : "user",
    settings,
    createdAt: (user.createdAt ?? new Date()).toISOString(),
  };
}

function isSecure(request: Request) {
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return false;
  }
}

function cookieBase(request: Request) {
  return { httpOnly: true, sameSite: "lax" as const, secure: isSecure(request), path: "/" };
}

function requestMeta(request: Request) {
  return {
    userAgent: request.headers.get("user-agent")?.slice(0, 255) ?? "",
    ip:
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "",
  };
}

/** Mints an access JWT and persists a fresh refresh session. */
export async function issueSession(user: StoredUser, request: Request): Promise<SessionTokens> {
  await connectDB();
  const id = user._id.toString();
  const accessToken = await signAccessToken({
    sub: id,
    email: user.email,
    name: user.name ?? "",
    role: user.role === "admin" ? "admin" : "user",
  });
  const { token, hash } = createRefreshToken();
  await RefreshSessionModel.create({
    userId: user._id,
    tokenHash: hash,
    expiresAt: refreshExpiry(),
    ...requestMeta(request),
  });
  return { accessToken, refreshToken: token };
}

/**
 * Rotates a refresh token: the old hash is replaced in place and a new access
 * token is issued, so a stolen refresh cookie is single-use.
 */
export async function rotateSession(
  rawToken: string,
  request: Request
): Promise<{ tokens: SessionTokens; user: AuthUser } | null> {
  if (!isDbConfigured()) return null;
  await connectDB();
  const session = await RefreshSessionModel.findOne({ tokenHash: hashRefreshToken(rawToken) });
  if (!session) return null;
  if (new Date(session.expiresAt).getTime() <= Date.now()) {
    await session.deleteOne();
    return null;
  }

  const user = (await UserModel.findById(session.userId).lean()) as StoredUser | null;
  if (!user) {
    await session.deleteOne();
    return null;
  }

  const { token, hash } = createRefreshToken();
  session.tokenHash = hash;
  session.expiresAt = refreshExpiry();
  session.lastUsedAt = new Date();
  const meta = requestMeta(request);
  session.userAgent = meta.userAgent;
  session.ip = meta.ip;
  await session.save();

  const accessToken = await signAccessToken({
    sub: user._id.toString(),
    email: user.email,
    name: user.name ?? "",
    role: user.role === "admin" ? "admin" : "user",
  });

  return {
    tokens: { accessToken, refreshToken: token },
    user: toAuthUser(user),
  };
}

export async function revokeSession(rawToken: string | undefined) {
  if (!rawToken || !isDbConfigured()) return;
  await connectDB();
  await RefreshSessionModel.deleteOne({ tokenHash: hashRefreshToken(rawToken) });
}

export function setAuthCookies(response: NextResponse, tokens: SessionTokens, request: Request) {
  const base = cookieBase(request);
  response.cookies.set(ACCESS_COOKIE, tokens.accessToken, {
    ...base,
    maxAge: ACCESS_TTL_MINUTES * 60,
  });
  response.cookies.set(REFRESH_COOKIE, tokens.refreshToken, {
    ...base,
    maxAge: REFRESH_TTL_DAYS * 86_400,
  });
}

export function clearAuthCookies(response: NextResponse, request: Request) {
  const base = cookieBase(request);
  for (const name of [ACCESS_COOKIE, REFRESH_COOKIE]) {
    response.cookies.set(name, "", { ...base, maxAge: 0 });
  }
}

/** Current account from the access-token cookie, or null when expired/missing. */
export async function getAuthUser(): Promise<AuthUser | null> {
  if (!isDbConfigured()) return null;
  const store = await cookies();
  const token = store.get(ACCESS_COOKIE)?.value;
  if (!token) return null;
  const claims = await verifyAccessToken(token);
  if (!claims) return null;

  await connectDB();
  const user = (await UserModel.findById(claims.sub).lean()) as StoredUser | null;
  return user ? toAuthUser(user) : null;
}

export function unauthorized() {
  return Response.json({ error: "Unauthorized", code: "unauthorized" }, { status: 401 });
}

export function forbidden() {
  return Response.json({ error: "Forbidden", code: "forbidden" }, { status: 403 });
}

/** Admin-only endpoints share this guard so no route forgets the role check. */
export async function getAdminUser(): Promise<AuthUser | null> {
  const user = await getAuthUser();
  return user?.role === "admin" ? user : null;
}
