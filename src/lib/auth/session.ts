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
import { UNKNOWN_CLIENT_IP, clientIp } from "@/lib/client-ip";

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

export function isSecureRequest(request: Request) {
  if (process.env.NODE_ENV === "production") return true;

  const forwarded = request.headers.get("x-forwarded-proto");
  if (forwarded) return forwarded.split(",")[0]?.trim() === "https";

  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return false;
  }
}

function cookieBase(request: Request) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isSecureRequest(request),
    path: "/",
    priority: "high" as const,
  };
}

function requestMeta(request: Request) {
  const ip = clientIp(request.headers);
  return {
    userAgent: request.headers.get("user-agent")?.slice(0, 255) ?? "",
    // Never persist a spoofable raw header; an undeclared proxy yields "".
    ip: ip === UNKNOWN_CLIENT_IP ? "" : ip,
  };
}

function readCookie(request: Request, name: string) {
  const header = request.headers.get("cookie");
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return value.join("=");
  }
  return undefined;
}

/** Mints an access JWT and persists a fresh refresh session. */
export async function issueSession(user: StoredUser, request: Request): Promise<SessionTokens> {
  await connectDB();

  // Signing in replaces the browser's previous refresh session instead of
  // leaving an orphaned token that stays valid for its full lifetime.
  const previous = readCookie(request, REFRESH_COOKIE);
  if (previous) {
    await RefreshSessionModel.deleteOne({ tokenHash: hashRefreshToken(previous) });
  }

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
 * Rotates a refresh token atomically: the database only accepts the old hash
 * once, so two concurrent exchanges cannot both mint a session and a stolen
 * refresh cookie cannot be replayed after the legitimate client rotates it.
 */
export async function rotateSession(
  rawToken: string,
  request: Request
): Promise<{ tokens: SessionTokens; user: AuthUser } | null> {
  if (!rawToken || !isDbConfigured()) return null;
  await connectDB();

  const now = new Date();
  const currentHash = hashRefreshToken(rawToken);
  const { token, hash } = createRefreshToken();
  const meta = requestMeta(request);

  const session = await RefreshSessionModel.findOneAndUpdate(
    { tokenHash: currentHash, expiresAt: { $gt: now } },
    {
      $set: {
        tokenHash: hash,
        // Remember the token we just replaced. A request that was already in
        // flight with the old cookie can still be recognised as this account.
        previousTokenHash: currentHash,
        expiresAt: refreshExpiry(),
        lastUsedAt: now,
        userAgent: meta.userAgent,
        ip: meta.ip,
      },
    },
    { new: true }
  ).lean();

  if (!session) {
    // Drop an expired row left behind for this token; anything else is invalid.
    await RefreshSessionModel.deleteOne({
      tokenHash: currentHash,
      expiresAt: { $lte: now },
    });
    return null;
  }

  const user = (await UserModel.findById(session.userId).lean()) as StoredUser | null;
  if (!user) {
    await RefreshSessionModel.deleteOne({ _id: session._id });
    return null;
  }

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

/**
 * How long a just-rotated token still resolves to its account. A page load can
 * fire the session probe and an authenticated page request at the same moment;
 * only one response rotates the refresh cookie, and the loser must not report a
 * guest while the browser already holds the winner's fresh cookies.
 */
const ROTATION_GRACE_MS = 15_000;

export interface ResumedSession {
  user: AuthUser;
  accessToken: string;
}

/**
 * Resolves the account for a refresh token that another request rotated within
 * the last few seconds. Only an access token is minted: the winning response
 * already stored the new refresh cookie, so writing our stale one here would
 * undo its rotation.
 */
export async function resumeRotatedSession(rawToken: string): Promise<ResumedSession | null> {
  if (!rawToken || !isDbConfigured()) return null;
  await connectDB();

  const session = await RefreshSessionModel.findOne({
    previousTokenHash: hashRefreshToken(rawToken),
    lastUsedAt: { $gt: new Date(Date.now() - ROTATION_GRACE_MS) },
  }).lean();
  if (!session) return null;

  const user = (await UserModel.findById(session.userId).lean()) as StoredUser | null;
  if (!user) return null;

  const accessToken = await signAccessToken({
    sub: user._id.toString(),
    email: user.email,
    name: user.name ?? "",
    role: user.role === "admin" ? "admin" : "user",
  });

  return { user: toAuthUser(user), accessToken };
}

export async function revokeSession(rawToken: string | undefined) {
  if (!rawToken || !isDbConfigured()) return;
  await connectDB();
  await RefreshSessionModel.deleteOne({ tokenHash: hashRefreshToken(rawToken) });
}

export function setAuthCookies(response: NextResponse, tokens: SessionTokens, request: Request) {
  response.headers.set("Cache-Control", "no-store");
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

/**
 * Refreshes only the access cookie. Used when a concurrent request already
 * rotated the refresh token: the browser keeps that winner's refresh cookie.
 */
export function setAccessCookie(response: NextResponse, accessToken: string, request: Request) {
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set(ACCESS_COOKIE, accessToken, {
    ...cookieBase(request),
    maxAge: ACCESS_TTL_MINUTES * 60,
  });
}

export function clearAuthCookies(response: NextResponse, request: Request) {
  response.headers.set("Cache-Control", "no-store");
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
  return Response.json(
    { error: "Unauthorized", code: "unauthorized" },
    { status: 401, headers: { "Cache-Control": "no-store" } }
  );
}

export function forbidden() {
  return Response.json(
    { error: "Forbidden", code: "forbidden" },
    { status: 403, headers: { "Cache-Control": "no-store" } }
  );
}

/** Admin-only endpoints share this guard so no route forgets the role check. */
export async function getAdminUser(): Promise<AuthUser | null> {
  const user = await getAuthUser();
  return user?.role === "admin" ? user : null;
}
