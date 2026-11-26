"use client";

import { useMemo, useState } from "react";
import { Check, Gamepad2, Volume2, X } from "lucide-react";
import Link from "next/link";
import { useProgress } from "@/components/providers";
import { Badge, Button, Modal, ProgressBar } from "@/components/ui";
import { playSfx, pronounceWord } from "@/lib/audio";
import type { StudyLog, Word } from "@/lib/types";
import ResultReviewView, {
  type GameQuestionReviewItem,
  type LearnedWordReviewItem,
} from "@/components/ResultReviewView";

export type CompletionType = "study" | "game" | "review";

export interface CompletionScreenProps {
  type: CompletionType;
  /** Label like "PHIÊN HỌC 01" or "GHÉP TỪ 02" */
  categoryLabel?: string;
  /** Breadcrumb middle section e.g. "Phiên học 01" or "Ghép từ 02" */
  breadcrumbText?: string;

  /** Score & stats */
  score?: number;
  total?: number;
  accuracy?: number;
  targetPct?: number;

  /** Study specifics */
  wordsLearned?: Word[];
  durationMinutes?: number;
  durationLabel?: string;
  xpEarned?: number;

  /** Missed words for games or review */
  missedWords?: Array<Word | string>;

  /** Detailed review items */
  learnedReviewItems?: LearnedWordReviewItem[];
  gameReviewItems?: GameQuestionReviewItem[];

  /** Custom title & subtitle */
  title?: string;
  subtitle?: string;

  /** Actions */
  onPrimaryAction: () => void;
  primaryActionLabel?: string;
  onSecondaryAction?: () => void;
  secondaryActionLabel?: string;
  onExit?: () => void;
  exitHref?: string;
  exitLabel?: string;
}

/**
 * Calculates weekdays T2 (Mon) -> CN (Sun) completion status for the current week
 */
function getWeekDaysStatus(logs: Record<string, StudyLog> = {}) {
  const today = new Date();
  const currentDayOfWeek = today.getDay(); // 0 is Sunday, 1 is Monday ... 6 is Saturday
  const mondayOffset = currentDayOfWeek === 0 ? -6 : 1 - currentDayOfWeek;

  const monday = new Date(today);
  monday.setDate(today.getDate() + mondayOffset);

  const labels = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

  return labels.map((label, idx) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + idx);
    const dateKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
      d.getDate()
    ).padStart(2, "0")}`;
    const log = logs[dateKey];
    const isPastOrToday = d <= today;
    const hasActivity = Boolean(
      log && ((log.newWords ?? 0) + (log.reviews ?? 0) + (log.correct ?? 0) > 0)
    );
    // Mark today as active because a session just completed
    const isCurrentDay = idx === (currentDayOfWeek === 0 ? 6 : currentDayOfWeek - 1);
    const isActive = isPastOrToday && (hasActivity || isCurrentDay);

    return {
      label,
      dateKey,
      isActive,
      isCurrentDay,
    };
  });
}

export default function CompletionScreen({
  type,
  categoryLabel,
  breadcrumbText,
  score = 0,
  total = 0,
  accuracy: overrideAccuracy,
  targetPct = 80,
  wordsLearned = [],
  durationMinutes,
  durationLabel,
  xpEarned,
  missedWords = [],
  title,
  subtitle,
  learnedReviewItems,
  gameReviewItems,
  onPrimaryAction,
  primaryActionLabel,
  onSecondaryAction,
  secondaryActionLabel,
  onExit,
  exitHref,
  exitLabel: propExitLabel,
}: CompletionScreenProps) {
  const { streak, progress } = useProgress();
  const [showWordsModal, setShowWordsModal] = useState(false);
  const [viewMode, setViewMode] = useState<"summary" | "details">("summary");

  const exitLabel =
    propExitLabel ||
    (type === "game"
      ? "Về danh sách trò chơi"
      : type === "review"
      ? "Về lịch ôn tập"
      : "Về trang chủ");

  // Effective learned items (synthetic fallback if wordsLearned passed)
  const resolvedLearnedItems = useMemo<LearnedWordReviewItem[] | undefined>(() => {
    if (learnedReviewItems && learnedReviewItems.length > 0) return learnedReviewItems;
    if (wordsLearned && wordsLearned.length > 0) {
      return wordsLearned.map((w) => ({
        id: w.id,
        word: w,
        hasTyped: false,
      }));
    }
    return undefined;
  }, [learnedReviewItems, wordsLearned]);

  // Compute accuracy
  const computedAccuracy = useMemo(() => {
    if (typeof overrideAccuracy === "number") return overrideAccuracy;
    if (total > 0) return Math.round((score / total) * 100);
    return 100;
  }, [overrideAccuracy, score, total]);

  // Determine state:
  // - Study: always celebration
  // - Game/Review: good if computedAccuracy >= 70% (or targetPct)
  const isGood = type === "study" ? true : computedAccuracy >= 70;

  // Asset selection
  const illustrationSrc = useMemo(() => {
    if (type === "study") {
      return "/assets/final-scene/study-session-completed.svg";
    }
    return isGood
      ? "/assets/final-scene/welldone-game.svg"
      : "/assets/final-scene/bad-game.svg";
  }, [type, isGood]);

  // Badge text
  const badgeLabel = useMemo(() => {
    if (type === "study") return "MỤC TIÊU HÔM NAY ĐÃ XONG";
    return isGood ? "VƯỢT QUA THỬ THÁCH" : "THÊM MỘT CHÚT NỮA THÔI";
  }, [type, isGood]);

  // Heading
  const displayTitle = useMemo(() => {
    if (title) return title;
    if (type === "study") return "Thêm một phiên học, thêm nhiều từ mới!";
    if (isGood) return "Trí nhớ đỉnh thật! Bạn làm tốt lắm.";
    return "Chưa đạt lần này, nhưng bạn đang tiến bộ.";
  }, [title, type, isGood]);

  // Subtitle
  const displaySubtitle = useMemo(() => {
    if (subtitle) return subtitle;
    if (type === "study") {
      return "Bạn vừa dành thời gian cho bản thân. Từng chút một, tiếng Anh tốt hơn mỗi ngày.";
    }
    if (isGood) {
      return `${score}/${total || score} câu trả lời chính xác. Những từ mới đang dần trở nên quen thuộc!`;
    }
    return `Bạn đã nhớ đúng ${score} từ rồi! Cùng ôn lại để lần sau tự tin hơn nhé.`;
  }, [subtitle, type, isGood, score, total]);

  // Fallback defaults for labels
  const resolvedCategory = categoryLabel || (type === "study" ? "PHIÊN HỌC 01" : "GHÉP TỪ 02");
  const displayHeading =
    type === "study"
      ? "Kết quả phiên học"
      : type === "review"
      ? "Kết quả ôn tập"
      : "Kết quả trò chơi";

  // XP calculation
  const computedXp = useMemo(() => {
    if (typeof xpEarned === "number") return xpEarned;
    if (type === "study") {
      return wordsLearned.length > 0 ? wordsLearned.length * 5 : 30;
    }
    return isGood ? 20 : 10;
  }, [xpEarned, type, wordsLearned.length, isGood]);

  // Duration in minutes
  const computedDuration = durationMinutes ?? Math.max(1, Math.round((wordsLearned.length || 8) * 0.7));

  // Weekdays status for streak
  const weekdays = useMemo(() => getWeekDaysStatus(progress.logs), [progress.logs]);

  // Button text defaults
  const resolvedPrimaryLabel =
    primaryActionLabel ||
    (type === "study"
      ? "Tiếp tục hành trình"
      : isGood
      ? "Chơi vòng tiếp theo"
      : missedWords.length > 0
      ? `Ôn lại ${missedWords.length} từ chưa nhớ`
      : "Thử lại trò chơi");

  const resolvedSecondaryLabel =
    secondaryActionLabel !== undefined
      ? secondaryActionLabel
      : type === "study"
      ? wordsLearned.length > 0
        ? `Xem lại ${wordsLearned.length} từ đã học`
        : "Về trang chủ"
      : isGood || gameReviewItems?.length
      ? "Xem lại kết quả"
      : undefined;

  const showSecondary = Boolean(
    resolvedSecondaryLabel &&
    resolvedSecondaryLabel !== resolvedPrimaryLabel &&
    resolvedSecondaryLabel !== "Thử lại trò chơi" &&
    (onSecondaryAction || (type === "study" && wordsLearned.length > 0) || gameReviewItems?.length || resolvedLearnedItems?.length)
  );

  const handleSecondaryClick = () => {
    if (resolvedLearnedItems?.length || gameReviewItems?.length) {
      setViewMode("details");
      return;
    }
    if (onSecondaryAction) {
      onSecondaryAction();
    } else if (type === "study" && wordsLearned.length > 0) {
      setShowWordsModal(true);
    }
  };

  // The breadcrumb starts from the space the session was opened in, so a game
  // result does not point back to the vocabulary page.
  const breadcrumbHome =
    type === "game"
      ? { href: "/games", label: "Trò chơi" }
      : type === "review"
      ? { href: "/review", label: "Ôn tập" }
      : { href: "/vocabulary", label: "Học từ vựng" };

  const handleExitClick = () => {
    playSfx("button");
    onExit?.();
  };

  if (viewMode === "details") {
    return (
      <ResultReviewView
        title={
          type === "study"
            ? "Chi tiết từ vựng đã học"
            : type === "review"
            ? "Chi tiết kết quả ôn tập"
            : "Chi tiết kết quả trò chơi"
        }
        categoryLabel={resolvedCategory}
        learnedItems={resolvedLearnedItems}
        gameItems={gameReviewItems}
        onBack={() => setViewMode("summary")}
        onPrimaryAction={onPrimaryAction}
        primaryActionLabel={resolvedPrimaryLabel}
      />
    );
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-2 py-1 sm:px-4 sm:py-6 animate-in fade-in duration-300">
      {/* Top Header / Breadcrumbs (Desktop only - hidden on mobile to avoid overflow and scrolling) */}
      <div className="mb-3 sm:mb-5 hidden sm:flex items-center justify-between text-xs sm:text-sm font-semibold text-muted px-1">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <Link
            href={breadcrumbHome.href}
            className="font-extrabold text-primary hover:underline truncate"
          >
            {breadcrumbHome.label}
          </Link>
          <span className="text-muted/60">/</span>
          <span className="truncate">{breadcrumbText || resolvedCategory}</span>
          <span className="text-muted/60">/</span>
          <span className="text-ink font-bold">Tổng kết</span>
        </div>

        {type !== "game" &&
          (exitHref ? (
            <Link
              href={exitHref}
              onClick={() => playSfx("button")}
              className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-bold text-muted hover:bg-cream hover:text-ink transition shrink-0"
            >
              <span>{exitLabel}</span>
              <X size={15} />
            </Link>
          ) : onExit ? (
            <button
              type="button"
              onClick={() => {
                playSfx("button");
                onExit();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-bold text-muted hover:bg-cream hover:text-ink transition shrink-0"
            >
              <span>{exitLabel}</span>
              <X size={15} />
            </button>
          ) : null)}
      </div>

      {/* Main 2-Column Split Card */}
      <div className="relative overflow-hidden rounded-[24px] sm:rounded-[36px] border border-line bg-paper shadow-sm grid grid-cols-1 md:grid-cols-[45%_55%] lg:grid-cols-[43%_57%]">
        {/* Mobile close button (X icon top-right) */}
        {(exitHref || onExit) && (
          exitHref ? (
            <Link
              href={exitHref}
              onClick={() => playSfx("button")}
              className="absolute right-3 top-3 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-paper/90 text-muted shadow-xs sm:hidden hover:text-ink active:scale-95"
              aria-label="Đóng"
            >
              <X size={15} />
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => {
                playSfx("button");
                onExit?.();
              }}
              className="absolute right-3 top-3 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-paper/90 text-muted shadow-xs sm:hidden hover:text-ink active:scale-95"
              aria-label="Đóng"
            >
              <X size={15} />
            </button>
          )
        )}

        {/* Left Column: Visual Illustration & Encouragement */}
        <div
          className={`flex flex-col items-center justify-center p-4 sm:p-8 lg:p-10 text-center transition-colors ${
            !isGood ? "bg-[#FFF9EE]" : "bg-[#F6F4FE]"
          }`}
        >
          {/* Illustration */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={illustrationSrc}
            alt=""
            className="h-24 sm:h-44 lg:h-48 w-auto max-w-full object-contain drop-shadow-sm mb-2 sm:mb-4"
          />

          {/* Badge Pill */}
          <span
            className={`inline-block rounded-full px-2.5 py-0.5 sm:px-3.5 sm:py-1 text-3xs sm:text-2xs font-extrabold uppercase tracking-wider ${
              !isGood
                ? "bg-[#FEF7E0] border border-[#FEEFC3] text-[#B06000]"
                : "bg-[#E6F4EA] border border-[#CEEAD6] text-[#137333]"
            }`}
          >
            {badgeLabel}
          </span>

          {/* Title */}
          <h1 className="mt-1.5 sm:mt-3 font-display text-base sm:text-2xl lg:text-[1.7rem] font-extrabold text-ink leading-tight text-balance">
            {displayTitle}
          </h1>

          {/* Subtitle */}
          <p className="mt-1 sm:mt-2 text-2xs sm:text-sm font-medium leading-relaxed text-muted max-w-sm">
            {displaySubtitle}
          </p>
        </div>

        {/* Right Column: Score Breakdown & Next Actions */}
        <div className="flex flex-col justify-between p-4 sm:p-8 space-y-3 sm:space-y-5 bg-paper">
          <div>
            {/* Category / Small Header */}
            <p className="text-3xs sm:text-2xs font-extrabold uppercase tracking-wider text-muted">
              {resolvedCategory}
            </p>
            <h2 className="mt-0.5 font-display text-lg sm:text-2xl font-extrabold text-ink">
              {displayHeading}
            </h2>

            {/* 3-Column Stats Grid */}
            <div className="mt-2.5 sm:mt-4 grid grid-cols-3 divide-x divide-line rounded-2xl border border-line bg-cream/30 p-2 sm:p-4 text-center">
              {type === "study" ? (
                <>
                  <div className="px-1 sm:px-2">
                    <p className="font-display text-lg sm:text-2xl font-black text-ink">
                      {wordsLearned.length || score || 12}
                    </p>
                    <p className="mt-0.5 text-3xs sm:text-2xs font-semibold text-muted">từ đã học</p>
                  </div>
                  <div className="px-1 sm:px-2">
                    <p className="font-display text-lg sm:text-2xl font-black text-ink">
                      {durationLabel || `${computedDuration} phút`}
                    </p>
                    <p className="mt-0.5 text-3xs sm:text-2xs font-semibold text-muted">tập trung</p>
                  </div>
                  <div className="px-1 sm:px-2">
                    <p className="font-display text-lg sm:text-2xl font-black text-primary">
                      +{computedXp}
                    </p>
                    <p className="mt-0.5 text-3xs sm:text-2xs font-semibold text-muted">điểm XP</p>
                  </div>
                </>
              ) : isGood ? (
                <>
                  <div className="px-1 sm:px-2">
                    <p className="font-display text-lg sm:text-2xl font-black text-ink">
                      {score}/{total || score}
                    </p>
                    <p className="mt-0.5 text-3xs sm:text-2xs font-semibold text-muted">câu đúng</p>
                  </div>
                  <div className="px-1 sm:px-2">
                    <p className="font-display text-lg sm:text-2xl font-black text-[#178f86]">
                      {computedAccuracy}%
                    </p>
                    <p className="mt-0.5 text-3xs sm:text-2xs font-semibold text-muted">chính xác</p>
                  </div>
                  <div className="px-1 sm:px-2">
                    <p className="font-display text-lg sm:text-2xl font-black text-primary">
                      +{computedXp}
                    </p>
                    <p className="mt-0.5 text-3xs sm:text-2xs font-semibold text-muted">điểm XP</p>
                  </div>
                </>
              ) : (
                <>
                  <div className="px-1 sm:px-2">
                    <p className="font-display text-lg sm:text-2xl font-black text-ink">
                      {score}/{total || score}
                    </p>
                    <p className="mt-0.5 text-3xs sm:text-2xs font-semibold text-muted">câu đúng</p>
                  </div>
                  <div className="px-1 sm:px-2">
                    <p className="font-display text-lg sm:text-2xl font-black text-[#d95736]">
                      {computedAccuracy}%
                    </p>
                    <p className="mt-0.5 text-3xs sm:text-2xs font-semibold text-muted">chính xác</p>
                  </div>
                  <div className="px-1 sm:px-2">
                    <p className="font-display text-lg sm:text-2xl font-black text-ink">
                      {targetPct}%
                    </p>
                    <p className="mt-0.5 text-3xs sm:text-2xs font-semibold text-muted">mục tiêu</p>
                  </div>
                </>
              )}
            </div>

            {/* Context Card: Streak or Target or Missed Words */}
            <div className="mt-2.5 sm:mt-4">
              {type === "study" || type === "review" ? (
                /* Streak Card */
                <div className="rounded-2xl bg-[#F6F4FE] p-2.5 sm:p-4">
                  <div className="flex items-center justify-between text-2xs sm:text-xs font-bold text-ink">
                    <span>Giữ nhịp học mỗi ngày</span>
                    <span className="text-primary font-extrabold">
                      {Math.max(1, streak)} ngày liên tiếp
                    </span>
                  </div>

                  {/* Weekday check circles */}
                  <div className="mt-2 sm:mt-3 flex items-center justify-between gap-1">
                    {weekdays.map((item) => (
                      <div key={item.label} className="flex flex-col items-center gap-1 sm:gap-1.5 flex-1">
                        <span className="text-3xs sm:text-2xs font-extrabold text-muted">{item.label}</span>
                        <div
                          className={`flex h-6 w-6 sm:h-7 sm:w-7 items-center justify-center rounded-xl transition-all ${
                            item.isActive
                              ? "bg-primary text-white shadow-xs"
                              : "bg-paper text-muted/30 border border-line/60"
                          }`}
                        >
                          {item.isActive ? (
                            <Check size={12} strokeWidth={3} />
                          ) : (
                            <span className="h-1 w-1 sm:h-1.5 sm:w-1.5 rounded-full bg-muted/30" />
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : isGood ? (
                /* Target Achieved Card */
                <div className="rounded-2xl border border-mint/30 bg-[#EDF7ED] p-2.5 sm:p-4">
                  <div className="flex items-center justify-between text-2xs sm:text-xs font-extrabold text-[#1b7f5a] mb-1.5 sm:mb-2">
                    <span>Vượt mục tiêu {targetPct}% rồi!</span>
                    <span>{computedAccuracy}%</span>
                  </div>
                  <ProgressBar
                    value={computedAccuracy}
                    total={100}
                    barClassName="from-mint to-[#10b981]"
                  />
                  <p className="mt-1.5 sm:mt-2 text-3xs sm:text-xs font-medium text-muted">
                    Sẵn sàng thử sức với những từ khó hơn?
                  </p>
                </div>
              ) : (
                /* Missed Words Card */
                <div className="rounded-2xl border border-[#FFE2C2] bg-[#FFF4E5] p-2.5 sm:p-4">
                  <p className="text-2xs sm:text-xs font-bold text-[#B06000]">
                    {missedWords.length > 0
                      ? `${missedWords.length} từ đang chờ bạn ôn lại`
                      : "Cần thêm một chút luyện tập để thành thạo"}
                  </p>

                  {missedWords.length > 0 && (
                    <div className="mt-1.5 sm:mt-2.5 flex flex-wrap items-center gap-1 sm:gap-1.5">
                      {missedWords.slice(0, 3).map((w, i) => {
                        const wordText = typeof w === "string" ? w : w.word;
                        return (
                          <span
                            key={i}
                            className="rounded-lg sm:rounded-xl border border-[#F3DFC1] bg-white px-2 py-0.5 sm:px-2.5 sm:py-1 text-2xs sm:text-xs font-bold text-ink shadow-2xs"
                          >
                            {wordText}
                          </span>
                        );
                      })}
                      {missedWords.length > 3 && (
                        <span className="rounded-lg sm:rounded-xl border border-[#F3DFC1] bg-white px-1.5 py-0.5 sm:px-2 sm:py-1 text-3xs sm:text-2xs font-bold text-muted">
                          +{missedWords.length - 3}
                        </span>
                      )}
                    </div>
                  )}

                  <p className="mt-1.5 sm:mt-2 text-3xs sm:text-2xs font-medium text-[#B06000]/80">
                    Ôn nhanh một lượt rồi quay lại chinh phục nhé.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="space-y-1.5 sm:space-y-2 pt-1 sm:pt-2">
            {/* Primary Action Button */}
            <button
              type="button"
              onClick={() => {
                playSfx("button");
                onPrimaryAction();
              }}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-primary py-2.5 sm:py-3.5 px-4 sm:px-5 text-xs sm:text-sm font-extrabold text-white shadow-sm transition hover:bg-primary-hover active:scale-[0.99]"
            >
              {resolvedPrimaryLabel}
            </button>

            {/* A game result offers a prominent way back to the game list right below the retry button */}
            {type === "game" &&
              (exitHref ? (
                <Link
                  href={exitHref}
                  onClick={() => playSfx("button")}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl border border-line bg-paper py-2.5 sm:py-3 px-4 sm:px-5 text-xs sm:text-sm font-extrabold text-ink transition hover:border-primary/40 hover:bg-primary-soft/50 active:scale-[0.99]"
                >
                  <Gamepad2 size={16} /> {exitLabel}
                </Link>
              ) : onExit ? (
                <button
                  type="button"
                  onClick={handleExitClick}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl border border-line bg-paper py-2.5 sm:py-3 px-4 sm:px-5 text-xs sm:text-sm font-extrabold text-ink transition hover:border-primary/40 hover:bg-primary-soft/50 active:scale-[0.99]"
                >
                  <Gamepad2 size={16} /> {exitLabel}
                </button>
              ) : null)}

            {showSecondary && (
              <button
                type="button"
                onClick={() => {
                  playSfx("button");
                  handleSecondaryClick();
                }}
                className="w-full py-1 sm:py-2 text-center text-2xs sm:text-xs font-bold text-muted transition hover:text-ink"
              >
                {resolvedSecondaryLabel}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Motivational Footer Quote */}
      <p className="mt-2 sm:mt-6 text-center text-3xs sm:text-xs font-medium text-muted">
        Từng chút một, tiếng Anh tốt hơn mỗi ngày.
      </p>

      {/* Optional Word Review Modal when clicking "Xem lại X từ đã học" */}
      {wordsLearned.length > 0 && (
        <Modal
          open={showWordsModal}
          onClose={() => setShowWordsModal(false)}
          title={`Các từ đã học trong phiên (${wordsLearned.length} từ)`}
          wide
        >
          <div className="max-h-[60vh] space-y-2.5 overflow-y-auto pr-1">
            {wordsLearned.map((word) => (
              <div
                key={word.id}
                className="flex items-center justify-between rounded-2xl border border-line bg-paper p-3 transition hover:border-primary/40"
              >
                <div className="min-w-0 pr-3">
                  <div className="flex items-center gap-2">
                    <span className="font-display text-base font-extrabold text-ink">
                      {word.word}
                    </span>
                    {word.phoneticUs && (
                      <span className="font-mono text-2xs text-muted">
                        /{word.phoneticUs}/
                      </span>
                    )}
                    <Badge tone="neutral" className="text-3xs uppercase">
                      {word.level}
                    </Badge>
                  </div>
                  <p className="mt-0.5 line-clamp-1 text-xs font-medium text-muted">
                    {word.meaning}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    pronounceWord(word.word, {
                      audioUs: word.audioUs,
                      audioUk: word.audioUk,
                    })
                  }
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-line bg-cream text-muted transition hover:bg-primary-soft hover:text-primary"
                  title="Phát âm"
                >
                  <Volume2 size={15} />
                </button>
              </div>
            ))}
          </div>

          <div className="mt-4 flex justify-end">
            <Button onClick={() => setShowWordsModal(false)}>Đóng</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
