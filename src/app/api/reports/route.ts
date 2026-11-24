import type { NextRequest } from "next/server";
import { getAuthUser } from "@/lib/auth/session";
import { createWordReport } from "@/lib/report-store";
import type { WordReportReason } from "@/lib/types";

export const dynamic = "force-dynamic";

const VALID_REASONS: Set<string> = new Set([
  "wrong_meaning",
  "broken_audio",
  "typo",
  "bad_example",
  "wrong_topic",
  "wrong_level",
  "wrong_pos",
  "wrong_image",
  "wrong_level_topic",
  "other",
]);

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    if (!body.wordId || !body.word || !body.reason) {
      return Response.json(
        { error: "wordId, word, and reason are required" },
        { status: 400 }
      );
    }

    if (!VALID_REASONS.has(body.reason)) {
      return Response.json({ error: "Invalid report reason" }, { status: 400 });
    }

    const user = await getAuthUser();

    const report = await createWordReport({
      wordId: String(body.wordId),
      word: String(body.word),
      reason: body.reason as WordReportReason,
      description: body.description ? String(body.description) : "",
      suggestedCorrection: body.suggestedCorrection ? String(body.suggestedCorrection) : "",
      userId: user?.id,
      userEmail: user?.email,
    });

    return Response.json({ report }, { status: 201 });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Failed to create report" },
      { status: 500 }
    );
  }
}
