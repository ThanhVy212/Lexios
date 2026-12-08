"use client";

import { useEffect, useState } from "react";
import { Check, Download, Loader2, Trash2, WifiOff } from "lucide-react";
import { useOffline } from "@/components/offline";
import { useAuth, useSettings } from "@/components/providers";
import { Button } from "@/components/ui";
import {
  OFFLINE_DECKS_EVENT,
  downloadDeckOffline,
  isDeckDownloadedOffline,
  removeDeckOffline,
} from "@/lib/offline-decks";
import type { UserDeck, Word } from "@/lib/types";

type DownloadState = "idle" | "working" | "done" | "error";

/**
 * Stores a deck, its words, photos and pronunciations on this device. The
 * button lives in the deck detail bar and shows media progress while it runs;
 * a failed photo never aborts the rest of the deck.
 */
export default function OfflineDeckButton({
  deck,
  words,
}: {
  deck: UserDeck;
  words: Word[];
}) {
  const { user } = useAuth();
  const { settings, t } = useSettings();
  const { online } = useOffline();
  const [state, setState] = useState<DownloadState>("idle");
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [removing, setRemoving] = useState(false);

  // Follow the stored marker so a reload (or another screen deleting the
  // download) keeps the button honest instead of always starting at "idle".
  useEffect(() => {
    if (!user?.id) return;
    let alive = true;
    const sync = async () => {
      const downloaded = await isDeckDownloadedOffline(user.id, deck.id);
      if (!alive) return;
      setState((current) => {
        if (current === "working") return current;
        if (downloaded) return "done";
        return current === "done" ? "idle" : current;
      });
    };
    void sync();
    window.addEventListener(OFFLINE_DECKS_EVENT, sync);
    return () => {
      alive = false;
      window.removeEventListener(OFFLINE_DECKS_EVENT, sync);
    };
  }, [user?.id, deck.id]);

  const handleDownload = async () => {
    if (!user || !words.length || state === "working") return;
    setState("working");
    setProgress({ done: 0, total: 0 });
    try {
      await downloadDeckOffline(user.id, deck, words, settings, (done, total) =>
        setProgress({ done, total })
      );
      setState("done");
    } catch {
      setState("error");
    }
  };

  const handleRemove = async () => {
    if (!user || removing || !window.confirm(t("offline.removeConfirm", { name: deck.name }))) {
      return;
    }
    setRemoving(true);
    try {
      await removeDeckOffline(user.id, deck.id);
      setState("idle");
    } catch {
      // Keep the "downloaded" state so the learner can retry the removal.
    } finally {
      setRemoving(false);
    }
  };

  const working = state === "working";
  const done = state === "done";
  const label = !online
    ? t("offline.needNetwork")
    : working
      ? t("offline.downloading", progress)
      : done
        ? t("offline.downloaded")
        : state === "error"
          ? t("offline.retryDownload")
          : t("offline.download");

  return (
    <div className="flex items-center gap-1.5">
      <Button
        variant={done ? "soft" : "outline"}
        onClick={() => void handleDownload()}
        disabled={!online || working || removing || !words.length}
        title={done ? t("offline.updateHint") : t("offline.downloadHint")}
      >
        {!online ? (
          <WifiOff size={14} />
        ) : working ? (
          <Loader2 size={14} className="animate-spin" />
        ) : done ? (
          <Check size={14} />
        ) : (
          <Download size={14} />
        )}
        {label}
      </Button>

      {done && (
        <button
          type="button"
          onClick={() => void handleRemove()}
          disabled={working || removing}
          title={t("offline.removeHint")}
          aria-label={t("offline.remove")}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-line bg-paper text-[#b4442a] transition hover:bg-coral-soft disabled:opacity-50"
        >
          {removing ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
        </button>
      )}
    </div>
  );
}
