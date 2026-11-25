import type { NextRequest } from "next/server";
import { getAuthUser } from "@/lib/auth/session";
import { parseReportCreate } from "@/lib/report-input";
import { createWordReport } from "@/lib/report-store";
import { InputError, errorResponse } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const clean = parseReportCreate(await request.json());
    const user = await getAuthUser();

    const report = await createWordReport({
      ...clean,
      description: clean.description ?? "",
      suggestedCorrection: clean.suggestedCorrection ?? "",
      userId: user?.id,
      userEmail: user?.email,
    });

    return Response.json({ report }, { status: 201 });
  } catch (error) {
    if (error instanceof InputError) return errorResponse(error);
    console.error("[lexio] create report failed:", error);
    return Response.json({ error: "Failed to create report" }, { status: 500 });
  }
}
