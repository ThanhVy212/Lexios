import { forbidden, getAdminUser } from "@/lib/auth/session";
import {
  setAdminAchievementDeleted,
  updateAdminAchievement,
  type AdminAchievementPatch,
} from "@/lib/achievement-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Edits the text/target/rarity of one plate (or flips its `deleted` flag). */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getAdminUser();
  if (!user) return forbidden();

  try {
    const { id } = await params;
    const body = (await request.json()) as AdminAchievementPatch;
    const updated = await updateAdminAchievement(id, body);
    if (!updated) return Response.json({ error: "Achievement not found" }, { status: 404 });
    return Response.json({ achievement: updated });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Could not update achievement" },
      { status: 400 }
    );
  }
}

/** Soft delete: the plate leaves the learner catalogue, its claims stay. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getAdminUser();
  if (!user) return forbidden();

  try {
    const { id } = await params;
    const updated = await setAdminAchievementDeleted(id, true);
    if (!updated) return Response.json({ error: "Achievement not found" }, { status: 404 });
    return Response.json({ achievement: updated });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Could not delete achievement" },
      { status: 400 }
    );
  }
}
