import { NextResponse } from "next/server";
import { connectDB, isDbConfigured } from "@/lib/db";
import { verifyPassword } from "@/lib/auth/password";
import { issueSession, setAuthCookies, toAuthUser, type StoredUser } from "@/lib/auth/session";
import { UserModel } from "@/lib/models/User";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isDbConfigured()) {
    return NextResponse.json({ error: "db_not_configured" }, { status: 503 });
  }

  try {
    const body = (await request.json()) as { email?: string; password?: string };
    const email = (body.email ?? "").trim().toLowerCase();
    const password = body.password ?? "";
    if (!email || !password) {
      return NextResponse.json({ error: "invalid_credentials" }, { status: 400 });
    }

    await connectDB();
    // passwordHash is `select: false`, so it has to be requested explicitly.
    const user = await UserModel.findOne({ email }).select("+passwordHash");
    if (!user || !(await verifyPassword(password, user.passwordHash ?? ""))) {
      return NextResponse.json({ error: "invalid_credentials" }, { status: 401 });
    }

    user.lastLoginAt = new Date();
    await user.save();

    const stored = user.toObject() as unknown as StoredUser;
    const tokens = await issueSession(stored, request);
    const response = NextResponse.json({ user: toAuthUser(stored) });
    setAuthCookies(response, tokens, request);
    return response;
  } catch (error) {
    console.error("[lexio] login failed:", error);
    return NextResponse.json({ error: "login_failed" }, { status: 500 });
  }
}
