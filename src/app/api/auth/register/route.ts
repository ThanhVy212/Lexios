import { NextResponse } from "next/server";
import { connectDB, isDbConfigured } from "@/lib/db";
import { hashPassword } from "@/lib/auth/password";
import { issueSession, setAuthCookies, toAuthUser, type StoredUser } from "@/lib/auth/session";
import { UserModel } from "@/lib/models/User";
import { ensureUserWordsCollection } from "@/lib/user-words";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** bcrypt silently ignores everything after 72 bytes. */
const MAX_PASSWORD = 72;

export async function POST(request: Request) {
  if (!isDbConfigured()) {
    return NextResponse.json({ error: "db_not_configured" }, { status: 503 });
  }

  try {
    const body = (await request.json()) as { name?: string; email?: string; password?: string };
    const email = (body.email ?? "").trim().toLowerCase();
    const password = body.password ?? "";
    const name = (body.name ?? "").trim().slice(0, 80);

    if (!EMAIL_PATTERN.test(email)) {
      return NextResponse.json({ error: "invalid_email" }, { status: 400 });
    }
    if (password.length < 8 || password.length > MAX_PASSWORD) {
      return NextResponse.json({ error: "weak_password" }, { status: 400 });
    }

    await connectDB();
    const existing = await UserModel.findOne({ email }).lean();
    if (existing) {
      return NextResponse.json({ error: "email_taken" }, { status: 409 });
    }

    const passwordHash = await hashPassword(password);
    const created = await UserModel.create({
      email,
      passwordHash,
      name: name || email.split("@")[0],
      provider: "local",
    });

    // The personal word collection is shared by every account; make sure it
    // exists (and is indexed) before the first word is added.
    await ensureUserWordsCollection().catch((error) => {
      console.error("[lexio] could not prepare the word collections:", error);
    });

    const stored = created.toObject() as unknown as StoredUser;
    const tokens = await issueSession(stored, request);
    const response = NextResponse.json({ user: toAuthUser(stored) }, { status: 201 });
    setAuthCookies(response, tokens, request);
    return response;
  } catch (error) {
    console.error("[lexio] register failed:", error);
    return NextResponse.json({ error: "register_failed" }, { status: 500 });
  }
}
