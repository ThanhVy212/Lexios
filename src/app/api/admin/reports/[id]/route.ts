import type { NextRequest } from "next/server";
import { getAdminUser, unauthorized } from "@/lib/auth/session";
import { deleteWordReport, updateWordReportStatus } from "@/lib/report-store";
import type { WordReportStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const admin = await getAdminUser();
  if (!admin) return unauthorized();

  const { id } = await params;
  try {
    const body = await request.json();
    const updated = await updateWordReportStatus(id, {
      status: body.status as WordReportStatus | undefined,
      adminNote: body.adminNote !== undefined ? String(body.adminNote) : undefined,
    });

    if (!updated) return Response.json({ error: "Report not found" }, { status: 404 });

    return Response.json({ report: updated });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Failed to update report" },
      { status: 500 }
    );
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
