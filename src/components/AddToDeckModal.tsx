"use client";

import { useEffect, useState } from "react";
import { Check, Folder, FolderPlus, Loader2, Plus } from "lucide-react";
import { useAuth, useSettings } from "@/components/providers";
import { Button, Modal } from "@/components/ui";
import { createDeck, fetchDecks, updateDeckWords } from "@/lib/api";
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
  const [isCreating, setIsCreating] = useState(false);
  const [newDeckName, setNewDeckName] = useState("");
  const [creating, setCreating] = useState(false);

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

  const handleCreateAndAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDeckName.trim() || !word) return;

    setCreating(true);
    try {
      const created = await createDeck({
        name: newDeckName.trim(),
        wordIds: [word.id],
      });
      setDecks((prev) => [created, ...prev]);
      setNewDeckName("");
      setIsCreating(false);
      setNotice(t("decks.addedToDeck", { name: created.name }));
      setTimeout(() => setNotice(""), 2000);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "Could not create deck");
    } finally {
      setCreating(false);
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
        ) : (
          <div className="space-y-2">
            <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
              {decks.length === 0 && !isCreating ? (
                <p className="py-4 text-center text-xs font-medium text-muted">
                  {t("decks.empty")}
                </p>
              ) : (
                decks.map((deck) => {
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
                })
              )}
            </div>

            {isCreating ? (
              <form onSubmit={handleCreateAndAdd} className="pt-2">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    autoFocus
                    value={newDeckName}
                    onChange={(e) => setNewDeckName(e.target.value)}
                    placeholder={t("decks.namePlaceholder")}
                    className="h-10 flex-1 rounded-xl border border-line bg-paper px-3 text-xs font-semibold text-ink outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/10"
                  />
                  <Button type="submit" disabled={creating || !newDeckName.trim()}>
                    {creating ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                    {t("common.save")}
                  </Button>
                  <Button variant="ghost" type="button" onClick={() => setIsCreating(false)}>
                    {t("common.cancel")}
                  </Button>
                </div>
              </form>
            ) : (
              <Button
                variant="outline"
                className="w-full mt-2"
                onClick={() => setIsCreating(true)}
              >
                <FolderPlus size={15} />
                {t("decks.createAndAdd")}
              </Button>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
