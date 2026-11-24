"use client";

import { useEffect, useState } from "react";
import { Check, Folder, Loader2, Plus } from "lucide-react";
import Link from "next/link";
import { useAuth, useSettings } from "@/components/providers";
import { Button, Modal } from "@/components/ui";
import { fetchDecks, updateDeckWords } from "@/lib/api";
import type { UserDeck, Word } from "@/lib/types";

interface AddToDeckModalProps {
  word: Word | null;
  isOpen?: boolean;
  open?: boolean;
  onClose: () => void;
}

export default function AddToDeckModal({ word, isOpen, open, onClose }: AddToDeckModalProps) {
  const isVisible = open ?? isOpen ?? false;
  const { t } = useSettings();
  const { user } = useAuth();
  const [decks, setDecks] = useState<UserDeck[]>([]);
  const [loading, setLoading] = useState(true);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!isVisible || !user) return;
    let alive = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    fetchDecks()
      .then((res) => {
        if (!alive) return;
        setDecks(res);
        setLoading(false);
      })
      .catch(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [isVisible, user]);

  if (!word) return null;

  const handleToggleWord = async (deck: UserDeck) => {
    if (!word) return;
    const hasWord = deck.wordIds?.includes(word.id);
    const action = hasWord ? "remove" : "add";

    setAddingId(deck.id);
    try {
      const updated = await updateDeckWords(deck.id, [word.id], action);
      setDecks((prev) => prev.map((d) => (d.id === deck.id ? updated : d)));
      if (action === "add") {
        setNotice(t("decks.addedToDeck", { name: deck.name }));
        setTimeout(() => setNotice(""), 2000);
      }
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "Error");
    } finally {
      setAddingId(null);
    }
  };

  return (
    <Modal open={isVisible} onClose={onClose} title={t("decks.addToDeck")}>
      <div className="space-y-4">
        <div className="flex items-center gap-2 rounded-2xl border border-line bg-cream/70 p-3">
          <Folder size={16} className="text-primary" />
          <span className="text-xs font-extrabold text-ink">{word.word}</span>
          <span className="truncate text-xs font-medium text-muted">· {word.meaning}</span>
        </div>

        {notice && (
          <div className="rounded-xl bg-mint-soft p-2.5 text-center text-xs font-bold text-[#1b7f5a]">
            {notice}
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 size={24} className="animate-spin text-primary" />
          </div>
        ) : decks.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/assets/icons/empty-folder.svg" alt="" className="w-32 h-auto" />
            <p className="text-xs font-medium text-muted">{t("decks.empty")}</p>
            <Link href="/decks" onClick={onClose}>
              <Button variant="primary">
                {t("decks.create")}
              </Button>
            </Link>
          </div>
        ) : (
          <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
            {decks.map((deck) => {
              const hasWord = deck.wordIds?.includes(word.id);
              const isOperating = addingId === deck.id;

              return (
                <button
                  key={deck.id}
                  type="button"
                  onClick={() => void handleToggleWord(deck)}
                  disabled={isOperating}
                  className={`flex w-full items-center justify-between rounded-xl border p-2.5 text-left transition-all ${
                    hasWord
                      ? "border-primary/40 bg-primary-soft/50 text-ink"
                      : "border-line bg-paper text-muted hover:border-line-hard hover:text-ink"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="h-3 w-3 shrink-0 rounded-full"
                      style={{ backgroundColor: deck.color || "#6C4CF1" }}
                    />
                    <div className="min-w-0 truncate">
                      <p className="truncate text-xs font-extrabold text-ink">{deck.name}</p>
                      <p className="text-2xs font-semibold text-muted">
                        {t("decks.wordsCount", { count: deck.wordIds?.length ?? 0 })}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {isOperating ? (
                      <Loader2 size={16} className="animate-spin text-primary" />
                    ) : hasWord ? (
                      <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-primary text-white">
                        <Check size={14} />
                      </span>
                    ) : (
                      <span className="flex h-6 w-6 items-center justify-center rounded-lg border border-line bg-cream text-muted hover:text-ink">
                        <Plus size={14} />
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
