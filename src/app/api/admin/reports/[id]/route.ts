import type { NextRequest } from "next/server";
import { getAdminUser, unauthorized } from "@/lib/auth/session";
import { parseReportPatch } from "@/lib/report-input";
import { deleteWordReport, updateWordReportStatus } from "@/lib/report-store";
import { InputError, errorResponse } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const admin = await getAdminUser();
  if (!admin) return unauthorized();

  const { id } = await params;
  try {
    const patch = parseReportPatch(await request.json());
    const updated = await updateWordReportStatus(id, patch);

    if (!updated) return Response.json({ error: "Report not found" }, { status: 404 });

    return Response.json({ report: updated });
  } catch (error) {
    if (error instanceof InputError) return errorResponse(error);
    console.error("[lexio] admin report update failed:", error);
    return Response.json({ error: "Failed to update report" }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const admin = await getAdminUser();
  if (!admin) return unauthorized();

  const { id } = await params;
  const success = await deleteWordReport(id);
  if (!success) return Response.json({ error: "Report not found" }, { status: 404 });

  return Response.json({ success: true });
}
