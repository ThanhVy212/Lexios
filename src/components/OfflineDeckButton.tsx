"use client";

import { useState } from "react";
import { Check, Download, Loader2, WifiOff } from "lucide-react";
import { useOffline } from "@/components/offline";
import { useAuth, useSettings } from "@/components/providers";
import { Button } from "@/components/ui";
import { downloadDeckOffline } from "@/lib/offline-decks";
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
    <Button
      variant={done ? "soft" : "outline"}
      onClick={() => void handleDownload()}
      disabled={!online || working || !words.length}
      title={t("offline.downloadHint")}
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
  );
}
