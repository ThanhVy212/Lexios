import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { appOrigin, exchangeGoogleCode } from "@/lib/auth/google";
import {
  OAUTH_STATE_COOKIE,
  isSecureRequest,
  issueSession,
  setAuthCookies,
  type StoredUser,
} from "@/lib/auth/session";
import { connectDB } from "@/lib/db";
import { UserModel } from "@/lib/models/User";
import { ensureUserWordsCollection } from "@/lib/user-words";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const origin = appOrigin(request);
  const url = new URL(request.url);
  const clearState = (response: NextResponse) => {
    response.headers.set("Cache-Control", "no-store");
    response.cookies.set(OAUTH_STATE_COOKIE, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: isSecureRequest(request),
      path: "/",
      maxAge: 0,
    });
    return response;
  };
  const fail = (code: string) =>
    clearState(NextResponse.redirect(new URL(`/signin?error=${code}`, origin)));

  if (url.searchParams.get("error")) return fail("google_denied");

  const state = url.searchParams.get("state");
  const cookieState = (await cookies()).get(OAUTH_STATE_COOKIE)?.value;
  // Double-submit check: the state must match the cookie issued in /api/auth/google.
  if (!state || !cookieState || state !== cookieState) return fail("google_state");

  const code = url.searchParams.get("code");
  if (!code) return fail("google_code");

  try {
    const result = await exchangeGoogleCode(code, request);
    if (result.status === "unverified") return fail("google_unverified");
    if (result.status === "failed") return fail("google_failed");
    const profile = result.profile;

    await connectDB();

    let user = await UserModel.findOne({ googleId: profile.googleId });
    if (!user) {
      // An existing password account with the same address is linked, not duplicated.
      user = await UserModel.findOne({ email: profile.email });
      if (user) {
        user.googleId = profile.googleId;
        if (!user.avatar) user.avatar = profile.avatar;
        user.lastLoginAt = new Date();
        await user.save();
      } else {
        user = await UserModel.create({
          email: profile.email,
          name: profile.name,
          avatar: profile.avatar,
          provider: "google",
          googleId: profile.googleId,
        });
      }
    } else {
      user.lastLoginAt = new Date();
      if (!user.avatar && profile.avatar) user.avatar = profile.avatar;
      await user.save();
    }

    const tokens = await issueSession(user.toObject() as unknown as StoredUser, request);
    await ensureUserWordsCollection().catch((error) => {
      console.error("[lexio] could not prepare the word collections:", error);
    });
    const success = NextResponse.redirect(new URL("/", origin));
    setAuthCookies(success, tokens, request);
    return clearState(success);
  } catch (error) {
    console.error("[lexio] Google callback failed:", error);
    return fail("google_failed");
  }
}
