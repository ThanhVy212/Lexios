"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Clock,
  Edit2,
  Flag,
  RefreshCw,
  Search,
  Trash2,
  User,
  X,
} from "lucide-react";
import AdminWordEditorModal from "@/components/AdminWordEditorModal";
import { useAuth, useSettings } from "@/components/providers";
import {
  AudioButton,
  Badge,
  Button,
  Card,
  EmptyState,
  Spinner,
} from "@/components/ui";
import {
  deleteAdminReport,
  fetchAdminReports,
  fetchWord,
  updateAdminReport,
} from "@/lib/api";
import { useDebouncedValue } from "@/lib/use-words";
import type { Word, WordReport, WordReportReason, WordReportStatus } from "@/lib/types";

const STATUS_TABS: Array<{ id: WordReportStatus | "all"; labelKey: string }> = [
  { id: "pending", labelKey: "admin.reports.pending" },
  { id: "resolved", labelKey: "admin.reports.resolved" },
  { id: "dismissed", labelKey: "admin.reports.dismissed" },
  { id: "all", labelKey: "common.all" },
];

const REASON_OPTIONS: Array<{ value: WordReportReason | "all"; labelKey: string }> = [
  { value: "all", labelKey: "common.all" },
  { value: "wrong_meaning", labelKey: "report.reason.wrong_meaning" },
  { value: "broken_audio", labelKey: "report.reason.broken_audio" },
  { value: "typo", labelKey: "report.reason.typo" },
  { value: "bad_example", labelKey: "report.reason.bad_example" },
  { value: "wrong_topic", labelKey: "report.reason.wrong_topic" },
  { value: "wrong_level", labelKey: "report.reason.wrong_level" },
  { value: "wrong_pos", labelKey: "report.reason.wrong_pos" },
  { value: "wrong_image", labelKey: "report.reason.wrong_image" },
  { value: "wrong_level_topic", labelKey: "report.reason.wrong_level_topic" },
  { value: "other", labelKey: "report.reason.other" },
];

export default function AdminReportsPage() {
  const { t } = useSettings();
  const { user, ready } = useAuth();
  const isAdmin = ready && user?.role === "admin";

  const [status, setStatus] = useState<WordReportStatus | "all">("pending");
  const [reason, setReason] = useState<WordReportReason | "all">("all");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);

  const [reports, setReports] = useState<WordReport[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [operatingId, setOperatingId] = useState<string | null>(null);

  // Edit Word Modal
  const [editingReport, setEditingReport] = useState<WordReport | null>(null);
  const [editingWord, setEditingWord] = useState<Word | null>(null);

  const debouncedQ = useDebouncedValue(q);

  const reportQuery = useCallback(
    () =>
      fetchAdminReports({
        status,
        reason,
        q: debouncedQ,
        page,
        limit: 20,
      }),
    [status, reason, debouncedQ, page]
  );

  const loadReports = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const res = await reportQuery();
      setReports(res.reports);
      setPendingCount(res.pendingCount);
    } catch (err) {
      console.error("Could not load reports:", err);
    } finally {
      setLoading(false);
    }
  }, [isAdmin, reportQuery]);

  // Fetch in the effect itself so the first render is not followed by a
  // synchronous state update; `loadReports` stays for the refresh button.
  useEffect(() => {
    if (!isAdmin) return;
    let alive = true;
    reportQuery()
      .then((res) => {
        if (!alive) return;
        setReports(res.reports);
        setPendingCount(res.pendingCount);
        setLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        console.error("Could not load reports:", err);
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [isAdmin, reportQuery]);

  const handleUpdateStatus = async (reportId: string, nextStatus: WordReportStatus) => {
    setOperatingId(reportId);
    try {
      const updated = await updateAdminReport(reportId, { status: nextStatus });
      setReports((prev) =>
        status === "all"
          ? prev.map((r) => (r.id === reportId ? updated : r))
          : prev.filter((r) => r.id !== reportId)
      );
      if (nextStatus === "resolved" || nextStatus === "dismissed") {
        setPendingCount((c) => Math.max(0, c - 1));
      }
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "Error updating report");
    } finally {
      setOperatingId(null);
    }
  };

  const handleDelete = async (reportId: string) => {
    if (!window.confirm("Delete this report permanently?")) return;
    setOperatingId(reportId);
    try {
      await deleteAdminReport(reportId);
      setReports((prev) => prev.filter((r) => r.id !== reportId));
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "Error deleting report");
    } finally {
      setOperatingId(null);
    }
  };

  const handleOpenWordEditor = async (report: WordReport) => {
    setEditingReport(report);
    setOperatingId(report.id);
    try {
      const w = await fetchWord(report.wordId);
      if (w) {
        setEditingWord(w);
      } else {
        window.alert("Không tìm thấy từ trong cơ sở dữ liệu.");
        setEditingReport(null);
      }
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "Could not fetch word");
      setEditingReport(null);
    } finally {
      setOperatingId(null);
    }
  };

  const handleWordSaved = async () => {
    if (!editingReport) return;
    try {
      await updateAdminReport(editingReport.id, {
        status: "resolved",
        adminNote: "Đã cập nhật nội dung từ vựng theo báo cáo.",
      });

      setReports((prev) =>
        status === "pending"
          ? prev.filter((r) => r.id !== editingReport.id)
          : prev.map((r) =>
              r.id === editingReport.id
                ? { ...r, status: "resolved", adminNote: "Đã cập nhật từ vựng." }
                : r
            )
      );
      setPendingCount((c) => Math.max(0, c - 1));
    } catch (err) {
      console.error("Could not update report after saving word:", err);
    } finally {
      setEditingReport(null);
      setEditingWord(null);
    }
  };

  const reasonTone = (r: WordReportReason): "coral" | "sun" | "primary" | "mint" => {
    switch (r) {
      case "wrong_meaning":
        return "coral";
      case "broken_audio":
        return "sun";
      case "typo":
        return "primary";
      case "wrong_topic":
      case "wrong_level":
      case "wrong_pos":
      case "wrong_image":
        return "sun";
      default:
        return "mint";
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Badge tone="coral">
              <Flag size={12} /> {t("admin.tabs.reports")}
            </Badge>
            {pendingCount > 0 && (
              <Badge tone="coral">
                {pendingCount} {t("admin.reports.pending")}
              </Badge>
            )}
          </div>
          <h1 className="mt-3 font-display text-3xl font-extrabold text-ink sm:text-4xl">
            {t("admin.reports.title")}
          </h1>
          <p className="mt-1 text-sm font-medium text-muted">{t("admin.reports.subtitle")}</p>
        </div>

        <Button variant="outline" onClick={() => void loadReports()}>
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          {t("common.refresh")}
        </Button>
      </header>

      {/* Filter Tabs & Search */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Status Tabs */}
          <div className="flex rounded-2xl border border-line bg-paper p-1">
            {STATUS_TABS.map((tab) => {
              const active = status === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setLoading(true);
                    setStatus(tab.id);
                    setPage(1);
                  }}
                  className={`flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-extrabold transition ${
                    active
                      ? "bg-primary text-white shadow-sm"
                      : "text-muted hover:text-ink hover:bg-cream"
                  }`}
                >
                  <span>{t(tab.labelKey)}</span>
                  {tab.id === "pending" && pendingCount > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.2 text-2xs ${
                        active ? "bg-white/20 text-white" : "bg-coral-soft text-[#b4442a]"
                      }`}
                    >
                      {pendingCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Reason selector & Search */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={reason}
              onChange={(e) => {
                setLoading(true);
                setReason(e.target.value as WordReportReason | "all");
                setPage(1);
              }}
              className="h-10 rounded-xl border border-line bg-paper px-3 text-xs font-semibold text-ink outline-none transition focus:border-primary"
            >
              {REASON_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {t(opt.labelKey)}
                </option>
              ))}
            </select>

            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input
                type="text"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setPage(1);
                }}
                placeholder={t("common.search")}
                className="h-10 w-44 rounded-xl border border-line bg-paper pl-8 pr-3 text-xs font-medium text-ink outline-none transition focus:border-primary sm:w-56"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Reports List */}
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Spinner className="h-8 w-8" />
        </div>
      ) : reports.length === 0 ? (
        <Card className="p-12 text-center">
          <EmptyState
            emoji="🚩"
            title={t("admin.reports.empty")}
            description="Hiện không có báo cáo lỗi nào cần xử lý."
          />
        </Card>
      ) : (
        <div className="space-y-3">
          {reports.map((report) => {
            const isOperating = operatingId === report.id;

            return (
              <Card
                key={report.id}
                className="flex flex-col justify-between gap-4 p-5 transition hover:shadow-md sm:flex-row sm:items-start"
              >
                {/* Left side: Report content */}
                <div className="space-y-2.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-lg font-extrabold text-ink">
                      {report.word}
                    </span>
                    <AudioButton word={{ word: report.word, audioUs: "", audioUk: "" }} />

                    <Badge tone={reasonTone(report.reason)}>
                      {t(`report.reason.${report.reason}`)}
                    </Badge>

                    <span
                      className={`rounded-lg px-2 py-0.5 text-2xs font-extrabold ${
                        report.status === "pending"
                          ? "bg-coral-soft text-[#b4442a]"
                          : report.status === "resolved"
                          ? "bg-mint-soft text-[#1b7f5a]"
                          : "bg-cream text-muted"
                      }`}
                    >
                      {t(`admin.reports.${report.status}`)}
                    </span>
                  </div>

                  {/* User Note & Suggested Fix */}
                  {report.suggestedCorrection && (
                    <div className="rounded-xl border border-mint/40 bg-mint-soft/50 p-2.5 text-xs text-ink">
                      <span className="font-extrabold text-[#1b7f5a]">
                        {t("admin.reports.suggested")}{" "}
                      </span>
                      <span className="font-semibold">{report.suggestedCorrection}</span>
                    </div>
                  )}

                  {report.description && (
                    <p className="text-xs font-medium text-muted bg-cream/70 rounded-xl p-2.5">
                      &ldquo;{report.description}&rdquo;
                    </p>
                  )}

                  {/* Reporter Meta */}
                  <div className="flex flex-wrap items-center gap-3 text-2xs font-semibold text-muted">
                    {report.userEmail ? (
                      <span className="flex items-center gap-1">
                        <User size={12} /> {report.userEmail}
                      </span>
                    ) : (
                      <span>Khách ẩn danh</span>
                    )}
                    <span className="flex items-center gap-1">
                      <Clock size={12} /> {new Date(report.createdAt).toLocaleString()}
                    </span>
                    {report.adminNote && (
                      <span className="text-primary font-bold">
                        Ghi chú: {report.adminNote}
                      </span>
                    )}
                  </div>
                </div>

                {/* Right side: Action buttons */}
                <div className="flex flex-wrap items-center gap-2 shrink-0 sm:flex-col sm:items-end">
                  {/* One-click Edit Word */}
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => void handleOpenWordEditor(report)}
                    disabled={isOperating}
                  >
                    <Edit2 size={13} /> {t("admin.reports.editWord")}
                  </Button>

                  {/* Status Actions */}
                  {report.status === "pending" ? (
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void handleUpdateStatus(report.id, "resolved")}
                        disabled={isOperating}
                      >
                        <Check size={13} className="text-[#1b7f5a]" /> {t("admin.reports.resolve")}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void handleUpdateStatus(report.id, "dismissed")}
                        disabled={isOperating}
                        className="border border-line-hard text-muted hover:border-coral/60 hover:text-coral hover:bg-coral-soft/30 transition-colors shadow-none"
                      >
                        <X size={13} /> {t("admin.reports.dismiss")}
                      </Button>
                    </div>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void handleUpdateStatus(report.id, "pending")}
                      disabled={isOperating}
                    >
                      Mở lại
                    </Button>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleDelete(report.id)}
                    title={t("common.delete")}
                    className="p-1.5 text-muted hover:text-[#b4442a] rounded-lg transition"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Edit Word directly modal using shared AdminWordEditorModal */}
      <AdminWordEditorModal
        key={`${editingWord ? "edit" : "closed"}-${editingWord?.id ?? ""}`}
        open={Boolean(editingWord)}
        initial={editingWord}
        onClose={() => {
          setEditingReport(null);
          setEditingWord(null);
        }}
        onSaved={handleWordSaved}
        banner={
          editingReport ? (
            <div className="rounded-2xl border border-mint/40 bg-mint-soft/50 p-3 text-xs text-ink space-y-1">
              <div className="flex items-center gap-2 font-extrabold text-[#1b7f5a]">
                <Flag size={14} />
                <span>Báo cáo: {t(`report.reason.${editingReport.reason}`)}</span>
              </div>
              {editingReport.suggestedCorrection && (
                <p className="font-semibold text-ink">
                  <span className="text-muted">Đề xuất của người báo: </span>
                  {editingReport.suggestedCorrection}
                </p>
              )}
              {editingReport.description && (
                <p className="text-muted italic">
                  &ldquo;{editingReport.description}&rdquo;
                </p>
              )}
            </div>
          ) : null
        }
      />
    </div>
  );
}
