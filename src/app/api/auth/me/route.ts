import { connectDB } from "@/lib/db";
import { sanitizeSettings } from "@/lib/auth/settings";
import { getAuthUser, toAuthUser, unauthorized, type StoredUser } from "@/lib/auth/session";
import { UserModel } from "@/lib/models/User";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getAuthUser();
  if (!user) return unauthorized();
  return Response.json({ user }, { headers: { "Cache-Control": "no-store" } });
}

/** Updates the account settings and display name. */
export async function PATCH(request: Request) {
  const user = await getAuthUser();
  if (!user) return unauthorized();

  try {
    const body = (await request.json()) as { name?: unknown; settings?: unknown };
    const patch: Record<string, unknown> = {};

    const settings = sanitizeSettings(body.settings);
    if (Object.keys(settings).length) {
      patch.settings = { ...user.settings, ...settings };
    }
    if (typeof body.name === "string") {
      const name = body.name.trim().slice(0, 80);
      if (name) patch.name = name;
    }
    if (!Object.keys(patch).length) return Response.json({ user });

    await connectDB();
    const updated = (await UserModel.findByIdAndUpdate(user.id, { $set: patch }, { new: true }).lean()) as
      | StoredUser
      | null;
    return Response.json({ user: updated ? toAuthUser(updated) : user });
  } catch (error) {
    console.error("[lexio] profile update failed:", error);
    return Response.json({ error: "update_failed" }, { status: 500 });
  }
}
