"use client";

import { useMemo, useState } from "react";
import { ArrowLeft, Check, CheckCircle2, Volume2, X, XCircle } from "lucide-react";
import { Badge, Button } from "@/components/ui";
import { playSfx, pronounceWord } from "@/lib/audio";
import type { Word } from "@/lib/types";

export interface LearnedWordReviewItem {
  id: string;
  word: Word;
  /** Did the user retype/spell this word in the session? */
  hasTyped: boolean;
  /** What the user typed */
  userTyped?: string;
  /** Did the user type it correctly? */
  isCorrect?: boolean;
}

export interface GameQuestionReviewItem {
  id: string;
  /** "audio" (for listening/audio games) | "text" (for text prompt games) */
  promptType: "audio" | "text";
  /** Audio word or pronunciation */
  audioWord?: string;
  audioUs?: string;
  audioUk?: string;
  /** Text prompt, question, word, or sentence */
  promptText?: string;
  /** User's answer */
  userAnswer: string;
  /** Correct answer */
  correctAnswer: string;
  /** Is user answer correct */
  isCorrect: boolean;
  /** Vietnamese meaning or explanation */
  meaning?: string;
  /**
   * Whether the meaning line should be shown under the answer. Games that
   * already use the meaning as their prompt ("meaning → choose word") set this
   * to false so the review does not repeat it.
   */
  showMeaning?: boolean;
  /** Optional Word object if available */
  word?: Word;
}

export interface ResultReviewViewProps {
  title: string;
  categoryLabel?: string;
  onBack: () => void;
  onPrimaryAction?: () => void;
  primaryActionLabel?: string;

  /** For study sessions */
  learnedItems?: LearnedWordReviewItem[];

  /** For game results */
  gameItems?: GameQuestionReviewItem[];
}

export default function ResultReviewView({
  title,
  categoryLabel,
  onBack,
  onPrimaryAction,
  primaryActionLabel = "Tiếp tục",
  learnedItems,
  gameItems,
}: ResultReviewViewProps) {
  const [filter, setFilter] = useState<"all" | "correct" | "wrong">("all");

  const isStudy = Boolean(learnedItems && learnedItems.length > 0);

  // Stats calculation
  const { totalCount, correctCount, wrongCount } = useMemo(() => {
    if (isStudy && learnedItems) {
      let correct = 0;
      let wrong = 0;
      learnedItems.forEach((item) => {
        if (!item.hasTyped) {
          correct += 1;
        } else if (item.isCorrect) {
          correct += 1;
        } else {
          wrong += 1;
        }
      });
      return { totalCount: learnedItems.length, correctCount: correct, wrongCount: wrong };
    }
    if (gameItems) {
      const correct = gameItems.filter((item) => item.isCorrect).length;
      return { totalCount: gameItems.length, correctCount: correct, wrongCount: gameItems.length - correct };
    }
    return { totalCount: 0, correctCount: 0, wrongCount: 0 };
  }, [isStudy, learnedItems, gameItems]);

  // Filtered lists
  const filteredLearned = useMemo(() => {
    if (!learnedItems) return [];
    if (filter === "all") return learnedItems;
    if (filter === "correct") {
      return learnedItems.filter((item) => !item.hasTyped || item.isCorrect);
    }
    return learnedItems.filter((item) => item.hasTyped && !item.isCorrect);
  }, [learnedItems, filter]);

  const filteredGame = useMemo(() => {
    if (!gameItems) return [];
    if (filter === "all") return gameItems;
    if (filter === "correct") return gameItems.filter((item) => item.isCorrect);
    return gameItems.filter((item) => !item.isCorrect);
  }, [gameItems, filter]);

  return (
    <div className="mx-auto w-full max-w-3xl px-2 py-3 sm:px-4 sm:py-6 animate-in fade-in duration-200">
      {/* Top Bar with Back Button */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
        <button
          type="button"
          onClick={() => {
            playSfx("button");
            onBack();
          }}
          className="inline-flex items-center gap-2 rounded-xl bg-paper px-3 py-1.5 text-xs font-bold text-muted transition hover:bg-cream hover:text-ink active:scale-95 border border-line"
        >
          <ArrowLeft size={15} />
          <span>Quay lại tổng kết</span>
        </button>

        <div className="flex items-center gap-1.5 text-xs font-semibold text-muted">
          <span>{categoryLabel || "Chi tiết kết quả"}</span>
          <span>·</span>
          <span className="font-extrabold text-ink">{totalCount} mục</span>
        </div>
      </div>

      {/* Header Info Banner */}
      <div className="mb-5 rounded-[24px] border border-line bg-paper p-4 sm:p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-ink">
              {title}
            </h1>
            <p className="mt-1 text-xs text-muted">
              {isStudy
                ? "Danh sách từ vựng đã học và kết quả đối chiếu chép chính tả."
                : "Chi tiết các câu hỏi, câu trả lời của bạn và đáp án chính xác."}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-xl bg-mint-soft px-3 py-1.5 text-xs font-bold text-[#178f86]">
              <CheckCircle2 size={14} /> {correctCount} đúng
            </span>
            {wrongCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-xl bg-coral-soft px-3 py-1.5 text-xs font-bold text-[#d95736]">
                <XCircle size={14} /> {wrongCount} cần luyện
              </span>
            )}
          </div>
        </div>

        {/* Filter Tabs */}
        <div className="mt-4 flex items-center gap-1.5 border-t border-line/70 pt-3">
          <button
            type="button"
            onClick={() => setFilter("all")}
            className={`rounded-xl px-3 py-1 text-xs font-bold transition ${
              filter === "all"
                ? "bg-primary text-white shadow-xs"
                : "bg-cream text-muted hover:text-ink"
            }`}
          >
            Tất cả ({totalCount})
          </button>
          <button
            type="button"
            onClick={() => setFilter("correct")}
            className={`rounded-xl px-3 py-1 text-xs font-bold transition ${
              filter === "correct"
                ? "bg-[#178f86] text-white shadow-xs"
                : "bg-cream text-muted hover:text-ink"
            }`}
          >
            Đúng ({correctCount})
          </button>
          {wrongCount > 0 && (
            <button
              type="button"
              onClick={() => setFilter("wrong")}
              className={`rounded-xl px-3 py-1 text-xs font-bold transition ${
                filter === "wrong"
                  ? "bg-[#d95736] text-white shadow-xs"
                : "bg-cream text-muted hover:text-ink"
              }`}
            >
              Cần luyện thêm ({wrongCount})
            </button>
          )}
        </div>
      </div>

      {/* Review List */}
      <div className="space-y-3">
        {/* Study Session List */}
        {isStudy &&
          filteredLearned.map((item, idx) => {
            const { word, hasTyped, userTyped, isCorrect } = item;
            return (
              <div
                key={word.id || idx}
                className={`overflow-hidden rounded-[20px] border p-4 transition bg-paper ${
                  hasTyped && !isCorrect
                    ? "border-coral/40 bg-coral-soft/10"
                    : "border-line"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-display text-lg font-extrabold text-ink">
                      {word.word}
                    </span>
                    {word.phoneticUs && (
                      <span className="font-mono text-xs text-muted">
                        /{word.phoneticUs}/
                      </span>
                    )}
                    <Badge tone="neutral" className="text-3xs uppercase">
                      {word.level}
                    </Badge>

                    {/* Status badge */}
                    {hasTyped ? (
                      isCorrect ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-mint-soft border border-mint/40 px-2 py-0.5 text-3xs font-bold text-[#178f86]">
                          <Check size={11} strokeWidth={3} /> Chép đúng
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-coral-soft border border-coral/40 px-2 py-0.5 text-3xs font-bold text-[#d95736]">
                          <X size={11} strokeWidth={3} /> Chép sai
                        </span>
                      )
                    ) : (
                      <span className="rounded-full bg-cream px-2 py-0.5 text-3xs font-semibold text-muted">
                        Từ điển
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      pronounceWord(word.word, {
                        audioUs: word.audioUs,
                        audioUk: word.audioUk,
                      })
                    }
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-line bg-cream text-muted transition hover:bg-primary-soft hover:text-primary active:scale-95"
                    title="Nghe phát âm"
                  >
                    <Volume2 size={15} />
                  </button>
                </div>

                {/* Retype Comparison */}
                {hasTyped && (
                  <div className="mt-2.5 rounded-xl border border-line/60 bg-cream/50 p-2.5">
                    {isCorrect ? (
                      <div className="flex items-center gap-1.5 text-xs font-bold text-[#178f86]">
                        <Check size={13} strokeWidth={3} />
                        <span>Bạn đã chép:</span>
                        <span className="rounded-md bg-mint-soft px-1.5 py-0.5 underline">
                          {userTyped}
                        </span>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="flex items-center gap-1 rounded-lg bg-coral-soft px-2 py-0.5 font-bold text-[#d95736]">
                          <X size={12} strokeWidth={3} /> Bạn đã chép:{" "}
                          <span className="line-through ml-1">{userTyped || "(trống)"}</span>
                        </span>
                        <span className="flex items-center gap-1 rounded-lg bg-mint-soft px-2 py-0.5 font-bold text-[#178f86]">
                          <Check size={12} strokeWidth={3} /> Đáp án đúng: {word.word}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {/* Meaning & Definition */}
                <p className="mt-2 text-xs font-semibold leading-relaxed text-ink">
                  {word.meaning}
                </p>
                {word.example && (
                  <p className="mt-1 text-2xs italic text-muted">
                    “{word.example}”
                  </p>
                )}
              </div>
            );
          })}

        {/* Game Questions List */}
        {!isStudy &&
          filteredGame.map((item, idx) => {
            const meaning = item.meaning ?? item.word?.meaning;
            return (
              <div
                key={item.id || idx}
                className={`overflow-hidden rounded-[20px] border p-4 transition bg-paper ${
                  !item.isCorrect ? "border-coral/40 bg-coral-soft/10" : "border-line"
                }`}
              >
                {/* Header row: Question index & Status badge */}
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-2xs font-extrabold uppercase tracking-wider text-muted">
                    Câu {idx + 1}
                  </span>

                  {item.isCorrect ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-mint-soft border border-mint/40 px-2 py-0.5 text-3xs font-bold text-[#178f86]">
                      <Check size={11} strokeWidth={3} /> Chính xác
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-coral-soft border border-coral/40 px-2 py-0.5 text-3xs font-bold text-[#d95736]">
                      <X size={11} strokeWidth={3} /> Chưa chính xác
                    </span>
                  )}
                </div>

                {/* Prompt: Audio or Text */}
                <div className="flex items-center gap-2.5">
                  {item.promptType === "audio" ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          pronounceWord(item.audioWord || item.correctAnswer, {
                            audioUs: item.audioUs,
                            audioUk: item.audioUk,
                          })
                        }
                        className="flex items-center gap-1.5 rounded-xl border border-primary/40 bg-primary-soft/60 px-3 py-1.5 text-xs font-bold text-primary transition hover:bg-primary hover:text-white"
                      >
                        <Volume2 size={15} />
                        <span>Nghe lại đề bài</span>
                      </button>
                      {item.promptText && (
                        <span className="font-semibold text-xs text-muted">
                          {item.promptText}
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="font-display text-base font-extrabold text-ink">
                      {item.promptText}
                    </div>
                  )}

                  {/* Audio button for the prompt word if available */}
                  {item.promptType !== "audio" && (item.audioWord || item.promptText) && (
                    <button
                      type="button"
                      onClick={() => {
                        const wordToPronounce = item.audioWord || item.promptText || "";
                        pronounceWord(wordToPronounce, {
                          audioUs: item.audioUs,
                          audioUk: item.audioUk,
                        });
                      }}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line bg-cream text-muted hover:text-primary transition active:scale-95"
                      title="Phát âm từ vựng"
                    >
                      <Volume2 size={13} />
                    </button>
                  )}
                </div>

                {/* Answer comparison */}
                <div className="mt-3 rounded-xl border border-line/60 bg-cream/50 p-2.5">
                  {item.isCorrect ? (
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#178f86]">
                      <Check size={13} strokeWidth={3} />
                      <span>Bạn đã trả lời:</span>
                      <span className="rounded-md bg-mint-soft px-1.5 py-0.5 font-extrabold">
                        {item.userAnswer}
                      </span>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="flex items-center gap-1 rounded-lg bg-coral-soft px-2 py-0.5 font-bold text-[#d95736]">
                        <X size={12} strokeWidth={3} /> Bạn đã chọn:{" "}
                        <span className="line-through ml-1">{item.userAnswer || "(Chưa trả lời)"}</span>
                      </span>
                      <span className="flex items-center gap-1 rounded-lg bg-mint-soft px-2 py-0.5 font-bold text-[#178f86]">
                        <Check size={12} strokeWidth={3} /> Đáp án đúng: {item.correctAnswer}
                      </span>
                    </div>
                  )}
                </div>

                {/* Vietnamese meaning / explanation if available */}
                {meaning && item.showMeaning !== false && (
                  <div className="mt-2.5 rounded-xl border border-primary/15 bg-primary-soft/30 px-3 py-2">
                    <p className="text-2xs font-extrabold uppercase tracking-[0.12em] text-primary">
                      Nghĩa của từ
                    </p>
                    <p className="mt-0.5 text-xs font-semibold leading-relaxed text-ink">{meaning}</p>
                  </div>
                )}
              </div>
            );
          })}

        {/* Empty Filter State */}
        {((isStudy && filteredLearned.length === 0) || (!isStudy && filteredGame.length === 0)) && (
          <div className="rounded-2xl border border-dashed border-line bg-cream/30 p-8 text-center text-xs font-semibold text-muted">
            Không có mục nào trong bộ lọc này.
          </div>
        )}
      </div>

      {/* Bottom Floating Bar */}
      <div className="mt-6 flex items-center justify-between gap-3 border-t border-line pt-4">
        <Button variant="outline" onClick={onBack}>
          <ArrowLeft size={15} /> Quay lại tổng kết
        </Button>

        {onPrimaryAction && (
          <Button onClick={onPrimaryAction}>
            {primaryActionLabel}
          </Button>
        )}
      </div>
    </div>
  );
}
