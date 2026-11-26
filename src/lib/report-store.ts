import { connectDB, isDbConfigured } from "@/lib/db";
import { WordReportModel } from "@/lib/models/WordReport";
import type { WordReport, WordReportReason, WordReportStatus } from "@/lib/types";
import { clampInteger, searchText } from "@/lib/validation";

export interface CreateReportInput {
  wordId: string;
  word: string;
  reason: WordReportReason;
  description?: string;
  suggestedCorrection?: string;
  userId?: string;
  userEmail?: string;
}

export interface ReportQuery {
  status?: WordReportStatus | "all";
  reason?: WordReportReason | "all";
  q?: string;
  page?: number;
  limit?: number;
}

export interface ReportsResponse {
  reports: WordReport[];
  total: number;
  pendingCount: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

export async function createWordReport(input: CreateReportInput): Promise<WordReport> {
  if (!isDbConfigured()) throw new Error("Database not configured");
  await connectDB();

  const id = `rep_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const now = new Date().toISOString();

  const doc = await WordReportModel.create({
    id,
    wordId: input.wordId.trim(),
    word: input.word.trim(),
    reason: input.reason,
    description: (input.description ?? "").trim().slice(0, 1000),
    suggestedCorrection: (input.suggestedCorrection ?? "").trim().slice(0, 500),
    userId: input.userId ?? "",
    userEmail: input.userEmail ?? "",
    status: "pending",
    adminNote: "",
    resolvedAt: "",
    createdAt: now,
  });

  return doc.toObject() as unknown as WordReport;
}

export async function getWordReports(query: ReportQuery = {}): Promise<ReportsResponse> {
  if (!isDbConfigured()) {
    return { reports: [], total: 0, pendingCount: 0, page: 1, limit: 20, hasMore: false };
  }
  await connectDB();

  const page = clampInteger(query.page, 1, 1, 1_000_000);
  const limit = clampInteger(query.limit, 20, 1, 100);
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = {};
  if (query.status && query.status !== "all") {
    filter.status = query.status;
  }
  if (query.reason && query.reason !== "all") {
    filter.reason = query.reason;
  }
  const search = searchText(query.q);
  if (search) {
    const rx = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ word: rx }, { description: rx }, { suggestedCorrection: rx }, { userEmail: rx }];
  }

  const [docs, total, pendingCount] = await Promise.all([
    WordReportModel.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    WordReportModel.countDocuments(filter),
    WordReportModel.countDocuments({ status: "pending" }),
  ]);

  const reports = (docs as unknown as WordReport[]) ?? [];

  return {
    reports,
    total,
    pendingCount,
    page,
    limit,
    hasMore: skip + reports.length < total,
  };
}

export async function countPendingReports(): Promise<number> {
  if (!isDbConfigured()) return 0;
  await connectDB();
  return WordReportModel.countDocuments({ status: "pending" });
}

export async function updateWordReportStatus(
  id: string,
  patch: { status?: WordReportStatus; adminNote?: string }
): Promise<WordReport | null> {
  if (!isDbConfigured()) return null;
  await connectDB();

  const update: Record<string, unknown> = {};
  if (patch.status) {
    update.status = patch.status;
    if (patch.status === "resolved") {
      update.resolvedAt = new Date().toISOString();
    } else if (patch.status === "pending") {
      update.resolvedAt = "";
    }
  }
  if (patch.adminNote !== undefined) {
    update.adminNote = patch.adminNote.trim().slice(0, 2000);
  }

  const doc = await WordReportModel.findOneAndUpdate(
    { id },
    { $set: update },
    { new: true }
  ).lean();

  return (doc as unknown as WordReport) ?? null;
}

export async function deleteWordReport(id: string): Promise<boolean> {
  if (!isDbConfigured()) return false;
  await connectDB();
  const res = await WordReportModel.deleteOne({ id });
  return (res.deletedCount ?? 0) > 0;
}
