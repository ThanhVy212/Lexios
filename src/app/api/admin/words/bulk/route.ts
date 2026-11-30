import {
  bulkDeleteAdminWords,
  bulkUpdateAdminWords,
  type AdminWordQuery,
} from "@/lib/admin-words";
import { forbidden, getAdminUser } from "@/lib/auth/session";
import type { AdminWordScope } from "@/lib/types";
import {
  InputError,
  asRecord,
  errorResponse,
  isRecord,
  readRequiredString,
} from "@/lib/validation";
import { parseWordPatch, requireOwnerId } from "@/lib/word-input";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_TARGETS = 2000;

/**
 * Applies a bulk update or delete across a selection. `selectAll` reuses the
 * manager's current filter, so "change every B1 food word" is one request
 * instead of a page-by-page loop.
 */
export async function POST(request: Request) {
  const user = await getAdminUser();
  if (!user) return forbidden();

  try {
    const body = asRecord(await request.json());
    const action = body.action === "delete" ? "delete" : "update";
    const selectAll = body.selectAll === true;

    if (body.targets !== undefined && !Array.isArray(body.targets)) {
      throw new InputError("targets must be an array");
    }
    const readTargets = (value: unknown) =>
      (Array.isArray(value) ? value : []).slice(0, MAX_TARGETS).map((raw) => {
        const target = asRecord(raw, "target");
        return {
          id: readRequiredString(target.id, "target.id", { maxLength: 80 }),
          ownerId: requireOwnerId(target.ownerId),
        };
      });
    const targets = readTargets(body.targets);
    const exclude = readTargets(body.exclude);
    if (body.exclude !== undefined && !Array.isArray(body.exclude)) {
      throw new InputError("exclude must be an array");
    }

    if (!selectAll && !targets.length) {
      throw new InputError("Select at least one word");
    }

    const filterBody = isRecord(body.filter) ? body.filter : {};
    const filter: AdminWordQuery = {
      q: typeof filterBody.q === "string" ? filterBody.q : undefined,
      level: typeof filterBody.level === "string" ? filterBody.level : undefined,
      topic: typeof filterBody.topic === "string" ? filterBody.topic : undefined,
      source: typeof filterBody.source === "string" ? filterBody.source : undefined,
      scope: (["all", "dictionary", "personal"] as const).includes(
        filterBody.scope as AdminWordScope
      )
        ? (filterBody.scope as AdminWordScope)
        : "all",
    };

    const result =
      action === "delete"
        ? await bulkDeleteAdminWords(
            { targets, exclude, filter, selectAll },
            { id: user.id, email: user.email }
          )
        : await bulkUpdateAdminWords(
            { patch: parseWordPatch(body.patch), targets, exclude, filter, selectAll },
            { id: user.id, email: user.email }
          );
    return Response.json(result);
  } catch (error) {
    if (error instanceof InputError) return errorResponse(error);
    console.error("[lexio] admin bulk word action failed:", error);
    return Response.json({ error: "Could not apply the bulk action" }, { status: 400 });
  }
}
