"use client";

import { useEffect, useState } from "react";
import { CalendarDays, HardDrive, Loader2, Trash2 } from "lucide-react";
import { useAuth, useSettings } from "@/components/providers";
import { Badge, Button, Card } from "@/components/ui";
import {
  OFFLINE_DECKS_EVENT,
  clearOfflineDecks,
  listOfflineDecks,
  removeDeckOffline,
  type OfflineDeckRecord,
} from "@/lib/offline-decks";

/**
 * Explains where offline decks live on the device and lets the learner remove
 * one deck or every downloaded deck without guessing at browser settings.
 */
export default function OfflineDataCard() {
  const { user } = useAuth();
  const { t, language } = useSettings();
  const [records, setRecords] = useState<OfflineDeckRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [clearing, setClearing] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);

  useEffect(() => {
    if (!user?.id) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setRecords([]);
      setLoading(false);
      return;
    }
    let alive = true;
    const load = async () => {
      const next = await listOfflineDecks(user.id);
      if (!alive) return;
      setRecords(next);
      setLoading(false);
    };
    void load();
    window.addEventListener(OFFLINE_DECKS_EVENT, load);
    return () => {
      alive = false;
      window.removeEventListener(OFFLINE_DECKS_EVENT, load);
    };
  }, [user?.id]);

  const dateLocale = language === "zh" ? "zh-CN" : language === "en" ? "en-US" : "vi-VN";

  const handleRemove = async (record: OfflineDeckRecord) => {
    if (!user || removingId) return;
    if (!window.confirm(t("settings.offlineRemoveOneConfirm", { name: record.name }))) return;
    setRemovingId(record.deckId);
    try {
      await removeDeckOffline(user.id, record.deckId);
    } catch {
      // Leave the row in place if the browser refused the cleanup.
    } finally {
      setRemovingId(null);
    }
  };

  const handleClearAll = async () => {
    if (!user || clearing || !records.length) return;
    if (!window.confirm(t("settings.offlineRemoveAllConfirm"))) return;
    setClearing(true);
    try {
      await clearOfflineDecks(user.id);
    } catch {
      // Nothing else to do; the list still reflects what remains.
    } finally {
      setClearing(false);
    }
  };

  return (
    <Card className="p-5 sm:p-6 lg:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <HardDrive size={18} className="text-primary" />
          <h2 className="font-display text-lg font-extrabold text-ink">
            {t("settings.offlineData")}
          </h2>
          {records.length > 0 && (
            <Badge tone="mint">{t("settings.offlineDeckCount", { count: records.length })}</Badge>
          )}
        </div>
        {records.length > 0 && (
          <Button
            variant="danger"
            size="sm"
            onClick={() => void handleClearAll()}
            disabled={clearing}
          >
            {clearing ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
            {t("settings.offlineRemoveAll")}
          </Button>
        )}
      </div>

      <p className="mt-1 max-w-3xl text-xs font-medium leading-relaxed text-muted">
        {t("settings.offlineDataDesc")}
      </p>

      <div className="mt-3 flex items-start gap-2 rounded-2xl bg-cream/70 px-3.5 py-3">
        <HardDrive size={15} className="mt-0.5 shrink-0 text-primary" />
        <p className="text-xs font-semibold leading-relaxed text-ink">
          {t("settings.offlineDataWhere")}
        </p>
      </div>

      {loading ? (
        <div className="mt-4 flex items-center gap-2 text-xs font-bold text-muted">
          <Loader2 size={14} className="animate-spin" /> {t("common.loading")}
        </div>
      ) : records.length === 0 ? (
        <p className="mt-4 rounded-2xl border border-dashed border-line px-3.5 py-3 text-xs font-semibold text-muted">
          {t("settings.offlineEmpty")}
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-line/60 overflow-hidden rounded-2xl border border-line/70">
          {records.map((record) => (
            <li
              key={record.deckId}
              className="flex flex-wrap items-center justify-between gap-3 bg-cream/40 px-3.5 py-3"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-extrabold text-ink">{record.name}</p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-2xs font-bold text-muted">
                  <span>{t("decks.wordsCount", { count: record.wordCount })}</span>
                  <span aria-hidden>·</span>
                  <span className="inline-flex items-center gap-1">
                    <CalendarDays size={11} />
                    {t("settings.offlineDownloadedAt", {
                      date: new Date(record.downloadedAt).toLocaleDateString(dateLocale),
                    })}
                  </span>
                  {record.failed > 0 && (
                    <>
                      <span aria-hidden>·</span>
                      <span className="text-[#b4442a]">
                        {t("settings.offlineFailed", { count: record.failed })}
                      </span>
                    </>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleRemove(record)}
                disabled={removingId === record.deckId}
                title={t("offline.removeHint")}
                aria-label={t("offline.remove")}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-paper text-[#b4442a] transition hover:bg-coral-soft disabled:opacity-50"
              >
                {removingId === record.deckId ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Trash2 size={14} />
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
