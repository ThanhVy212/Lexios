"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import { Check, ChevronDown, Search, Volume2, X, Loader2, ZoomIn } from "lucide-react";
import { createPortal } from "react-dom";
import { useSettings } from "@/components/providers";
import { LEVELS, topicInfo, topicName } from "@/data/topics";
import type { Level, Word } from "@/lib/types";
import { prefetchTTS, pronounceWord } from "@/lib/audio";
import { cn, percent, sanitizeSpellingInput, spellingTokens } from "@/lib/utils";

export function Button({
  children,
  variant = "primary",
  size = "md",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "outline" | "danger" | "soft";
  size?: "sm" | "md" | "lg";
}) {
  const variants = {
    primary:
      "bg-primary text-white shadow-[0_12px_24px_-12px_rgba(108,76,241,0.8)] hover:bg-primary-deep active:scale-[0.98]",
    secondary: "bg-ink text-white hover:bg-[#33294f] active:scale-[0.98]",
    ghost: "bg-transparent text-ink hover:bg-[#f2ede4]",
    outline: "border border-line bg-paper text-ink hover:border-primary/40 hover:bg-primary-soft/50",
    danger: "bg-coral text-white hover:bg-[#f06a49] active:scale-[0.98]",
    soft: "bg-primary-soft text-primary hover:bg-[#e3dbff]",
  };
  const sizes = {
    sm: "h-9 px-3 text-xs rounded-xl gap-1.5",
    md: "h-10 px-4 text-xs rounded-2xl gap-2",
    lg: "h-12 px-5 text-sm rounded-2xl gap-2",
  };
  return (
    <button
      className={cn(
        "inline-flex items-center justify-center font-bold outline-none transition-all duration-200 focus-visible:ring-4 focus-visible:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-45",
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export function Card({
  children,
  className,
  onClick,
  id,
}: {
  children: ReactNode;
  className?: string;
  onClick?: () => void;
  id?: string;
}) {
  return (
    <div
      id={id}
      onClick={onClick}
      className={cn("card-surface rounded-[26px]", onClick && "cursor-pointer transition-all hover:-translate-y-0.5 hover:shadow-soft", className)}
    >
      {children}
    </div>
  );
}

export function Badge({
  children,
  className,
  tone = "neutral",
}: {
  children: ReactNode;
  className?: string;
  tone?: "neutral" | "primary" | "mint" | "coral" | "sun" | "sky";
}) {
  const tones = {
    neutral: "bg-[#f3efe8] text-muted",
    primary: "bg-primary-soft text-primary",
    mint: "bg-mint-soft text-[#178f86]",
    coral: "bg-coral-soft text-[#d95736]",
    sun: "bg-sun-soft text-[#a67800]",
    sky: "bg-sky-50 text-sky-600",
  };
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-2xs font-extrabold", tones[tone], className)}>
      {children}
    </span>
  );
}

export function LevelBadge({ level, className }: { level: Level; className?: string }) {
  const { language } = useSettings();
  const info = LEVELS[level] ?? LEVELS.B1;
  return (
    <span
      title={language === "en" ? info.en : language === "zh" ? info.zh : info.vi}
      className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-2xs font-extrabold", info.bg, info.color, className)}
    >
      {level}
    </span>
  );
}

export function TopicBadge({ topic, className }: { topic: string; className?: string }) {
  const { language } = useSettings();
  const info = topicInfo(topic);
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full bg-[#f3efe8] px-2 py-0.5 text-2xs font-bold text-muted", className)}>
      {/* Same artwork as the topic pickers, so badges and filters agree. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={info.icon} alt="" loading="lazy" className="h-4 w-4 shrink-0 rounded-[5px] object-cover" />
      {topicName(topic, language)}
    </span>
  );
}

export function ProgressBar({
  value,
  total,
  className,
  barClassName,
}: {
  value: number;
  total: number;
  className?: string;
  barClassName?: string;
}) {
  const pct = percent(value, total);
  return (
    <div className={cn("h-2.5 w-full overflow-hidden rounded-full bg-[#eee8de]", className)}>
      <div
        className={cn("h-full rounded-full bg-gradient-to-r from-primary to-[#a855f7] transition-all duration-700", barClassName)}
        style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
      />
    </div>
  );
}

export function ProgressRing({
  value,
  size = 96,
  stroke = 8,
  color = "#6c4cf1",
  track = "#eee8de",
  children,
}: {
  value: number;
  size?: number;
  stroke?: number;
  color?: string;
  track?: string;
  children?: ReactNode;
}) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (Math.min(100, Math.max(0, value)) / 100) * circumference;
  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={track} strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-all duration-1000"
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">{children}</div>
    </div>
  );
}

export function StatCard({
  icon,
  label,
  value,
  tone = "primary",
  hint,
}: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  tone?: "primary" | "mint" | "coral" | "sun" | "sky";
  hint?: string;
}) {
  const tones = {
    primary: "bg-primary-soft text-primary",
    mint: "bg-mint-soft text-[#178f86]",
    coral: "bg-coral-soft text-[#d95736]",
    sun: "bg-sun-soft text-[#a67800]",
    sky: "bg-sky-50 text-sky-600",
  };
  return (
    <div className="card-surface rounded-[22px] p-4">
      <div className={cn("mb-3 flex h-10 w-10 items-center justify-center rounded-2xl", tones[tone])}>{icon}</div>
      <p className="text-2xs font-extrabold uppercase tracking-[0.14em] text-muted">{label}</p>
      <p className="mt-1 font-display text-2xl font-extrabold text-ink">{value}</p>
      {hint && <p className="mt-0.5 text-xs font-medium text-muted">{hint}</p>}
    </div>
  );
}

export function WordImage({
  word,
  className,
  iconClassName,
  photoClassName,
  onlyWordImage = false,
  zoomable = true,
}: {
  word: Pick<Word, "word" | "topic" | "imageUrl">;
  className?: string;
  /** Size/layout classes applied only when rendering the fallback topic icon. */
  iconClassName?: string;
  /** Size/layout classes applied only when rendering the word's own photo. */
  photoClassName?: string;
  /** When true, render nothing if the word has no own photo (topic icon fallback counts as no image). */
  onlyWordImage?: boolean;
  /** When true (default), clicking a real word photo opens a larger lightbox preview. */
  zoomable?: boolean;
}) {
  const { settings } = useSettings();
  const info = topicInfo(word.topic);
  const wordPhoto = word.imageUrl?.trim();
  const hasOwnPhoto = Boolean(wordPhoto && wordPhoto !== info.icon);

  // Word photos first, then the very same flat topic glyph the pickers use.
  // Data saver skips the remote photo entirely, so no image bytes are fetched.
  const candidates = (
    onlyWordImage
      ? settings.dataSaver || !hasOwnPhoto
        ? []
        : [wordPhoto]
      : settings.dataSaver
        ? [info.icon]
        : [hasOwnPhoto ? wordPhoto : "", info.icon]
  ).filter(Boolean) as string[];
  const [attempt, setAttempt] = useState({ key: "", index: 0 });
  const [zoomedSource, setZoomedSource] = useState<string | null>(null);
  const key = candidates.join("|");
  const index = attempt.key === key ? attempt.index : 0;
  const source = candidates[index];
  const isIcon = Boolean(source && source === info.icon);
  const canZoom = Boolean(source && zoomable && !isIcon);
  const zoomed = Boolean(canZoom && zoomedSource === source);

  useEffect(() => {
    if (!zoomed) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setZoomedSource(null);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [zoomed]);

  if (!source) {
    if (onlyWordImage) return null;
    return <div className={cn("bg-cream", className, iconClassName)} />;
  }

  return (
    <>
      <div
        role={canZoom ? "button" : undefined}
        tabIndex={canZoom ? 0 : undefined}
        aria-label={canZoom ? `Phóng to ảnh: ${word.word}` : undefined}
        onClick={
          canZoom
            ? (event) => {
                event.preventDefault();
                event.stopPropagation();
                setZoomedSource(source);
              }
            : undefined
        }
        onKeyDown={
          canZoom
            ? (event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  event.stopPropagation();
                  setZoomedSource(source);
                }
              }
            : undefined
        }
        className={cn(
          "overflow-hidden",
          isIcon ? "flex items-center justify-center bg-cream" : "bg-[#f1ece4]",
          canZoom && "group/zoom relative cursor-zoom-in",
          className,
          isIcon ? iconClassName : photoClassName
        )}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={source}
          alt={word.word}
          loading="lazy"
          onError={() => setAttempt({ key, index: index + 1 })}
          className={
            isIcon
              ? "h-full w-full object-contain p-2.5"
              : "h-full w-full object-cover transition-transform duration-700 hover:scale-105"
          }
        />
        {canZoom && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/45 text-white opacity-75 shadow-sm backdrop-blur-xs transition-opacity group-hover/zoom:opacity-100"
          >
            <ZoomIn size={13} />
          </span>
        )}
      </div>

      {zoomed &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={word.word}
            onClick={(event) => {
              event.stopPropagation();
              setZoomedSource(null);
            }}
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          >
            <button
              type="button"
              aria-label="Đóng ảnh"
              onClick={(event) => {
                event.stopPropagation();
                setZoomedSource(null);
              }}
              className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-md transition-colors hover:bg-white/25"
            >
              <X size={20} />
            </button>
            <div
              onClick={(event) => event.stopPropagation()}
              className="relative flex max-h-[90vh] max-w-[92vw] flex-col items-center"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={source}
                alt={word.word}
                className="max-h-[85vh] max-w-full rounded-2xl object-contain shadow-2xl"
              />
            </div>
          </div>,
          document.body
        )}
    </>
  );
}

export function AudioButton({
  word,
  slow = false,
  className,
  label,
}: {
  word: Pick<Word, "word" | "audioUs" | "audioUk">;
  slow?: boolean;
  className?: string;
  label?: string;
}) {
  const { settings, t } = useSettings();
  return (
    <button
      type="button"
      onPointerEnter={() => {
        void prefetchTTS(word.word, { accent: settings.accent, voice: settings.voice });
      }}
      onFocus={() => {
        void prefetchTTS(word.word, { accent: settings.accent, voice: settings.voice });
      }}
      // Do not steal focus from a spelling/retype input: the keyboard and caret
      // must stay exactly where the learner was typing.
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => {
        event.stopPropagation();
        pronounceWord(word.word, {
          audioUs: word.audioUs,
          audioUk: word.audioUk,
          settings: { accent: settings.accent, rate: slow ? 0.55 : settings.rate },
          preferTts: slow,
        });
      }}
      className={cn(
        "inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-extrabold transition-all active:scale-95",
        slow
          ? "bg-sky-50 text-sky-600 hover:bg-sky-100"
          : "bg-primary-soft text-primary hover:bg-[#e3dbff]",
        className
      )}
      title={label ?? t("common.listen")}
    >
      <Volume2 size={15} />
      {label}
    </button>
  );
}

/** Text-to-speech button for example sentences and other free text. */
export function SpeakButton({
  text,
  label,
  className,
}: {
  text: string;
  label?: string;
  className?: string;
}) {
  const { settings, t } = useSettings();
  return (
    <button
      type="button"
      onPointerEnter={() => {
        void prefetchTTS(text, { accent: settings.accent, voice: settings.voice });
      }}
      onFocus={() => {
        void prefetchTTS(text, { accent: settings.accent, voice: settings.voice });
      }}
      onClick={(event) => {
        event.stopPropagation();
        pronounceWord(text, {
          settings: { accent: settings.accent, rate: settings.rate },
          preferTts: true,
        });
      }}
      title={label ?? t("common.listen")}
      className={cn(
        "inline-flex items-center gap-2 rounded-xl bg-sky-50 px-3 py-2 text-xs font-extrabold text-sky-600 transition-all hover:bg-sky-100 active:scale-95",
        className
      )}
    >
      <Volume2 size={15} />
      {label}
    </button>
  );
}

export function Modal({
  open,
  onClose,
  children,
  title,
  wide = false,
  dismissible = true,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  title?: ReactNode;
  wide?: boolean;
  /**
   * `false` makes the dialog modal in the strict sense: a stray click on the
   * backdrop or the Escape key no longer closes it, and the header close
   * button is hidden. Forms that would silently drop edits use this and offer
   * an explicit Cancel button instead.
   */
  dismissible?: boolean;
}) {
  const { t } = useSettings();

  useEffect(() => {
    if (!open) return;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  useEffect(() => {
    if (!open || !dismissible) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [dismissible, open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-[#1d1530]/45 p-0 backdrop-blur-sm sm:items-center sm:p-6"
      onClick={dismissible ? onClose : undefined}
    >
      <div
        className={cn(
          "animate-pop max-h-[92vh] w-full overflow-y-auto rounded-t-[30px] bg-paper p-5 shadow-soft sm:rounded-[30px] sm:p-6",
          wide ? "sm:max-w-4xl" : "sm:max-w-xl"
        )}
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="font-display text-xl font-extrabold text-ink">{title}</div>
          {dismissible && (
            <button
              type="button"
              onClick={onClose}
              aria-label={t("common.close")}
              className="rounded-xl bg-[#f3efe8] p-2 text-muted transition-colors hover:bg-[#e9e2d7]"
            >
              <X size={18} />
            </button>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}

type ConfirmAction = {
  label: string;
  onClick: () => void;
  disabled?: boolean;
};

/**
 * The app's single confirmation dialog: a centred card with a short question,
 * an optional detail block and two pill buttons. The action that carries the
 * decision is the filled button, placed on the right on desktop and on top on
 * phones, so the alternative can never be tapped by accident.
 *
 * Every exit, delete and reset flow goes through this component, which keeps
 * the wording, ordering and destructive styling identical across the app.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  children,
  primaryAction,
  secondaryAction,
  onDismiss,
}: {
  open: boolean;
  title: string;
  description?: string;
  /** Extra content between the copy and the buttons (word/deck being removed). */
  children?: ReactNode;
  primaryAction: ConfirmAction & { tone?: "primary" | "danger"; pending?: boolean };
  secondaryAction: ConfirmAction;
  /**
   * What Escape and a backdrop tap do. Call sites pass their harmless close
   * (keep studying, cancel the deletion); without it the dialog only closes
   * through its two buttons.
   */
  onDismiss?: () => void;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const busy = Boolean(primaryAction.pending);

  useEffect(() => {
    if (!open) return;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  // Move focus into the card so the dialog owns the keyboard. The panel itself
  // is focused (not a button) because Enter must never pick an answer for the
  // learner, and Tab still reaches both actions.
  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open || busy || !onDismiss) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDismiss();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onDismiss, open]);

  if (!open || typeof document === "undefined") return null;

  // A portal keeps the dialog above the page even when the trigger lives
  // inside a card whose backdrop-filter would otherwise trap `fixed`.
  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-[#1d1530]/40 px-4 py-6 backdrop-blur-sm"
      onClick={busy ? undefined : onDismiss}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className="animate-pop max-h-[calc(100dvh-2rem)] w-full max-w-[26rem] overflow-y-auto rounded-[28px] bg-paper px-6 py-7 text-center shadow-[0_30px_80px_-32px_rgba(29,21,48,0.6)] outline-none sm:px-8 sm:py-8"
        onClick={(event) => event.stopPropagation()}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
      >
        <h2 id={titleId} className="font-display text-xl font-extrabold leading-tight text-ink">
          {title}
        </h2>
        {description && (
          <p
            id={descriptionId}
            className="mx-auto mt-2 max-w-[19rem] text-sm font-medium leading-relaxed text-muted"
          >
            {description}
          </p>
        )}
        {children && <div className="mt-5">{children}</div>}
        <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row">
          <Button
            variant="outline"
            size="lg"
            onClick={secondaryAction.onClick}
            disabled={busy || secondaryAction.disabled}
            className="h-12 w-full shrink-0 rounded-full text-sm sm:flex-1"
          >
            {secondaryAction.label}
          </Button>
          <Button
            variant={primaryAction.tone === "danger" ? "danger" : "primary"}
            size="lg"
            onClick={primaryAction.onClick}
            disabled={primaryAction.disabled || secondaryAction.disabled}
            aria-busy={busy || undefined}
            className="h-12 w-full shrink-0 rounded-full text-sm sm:flex-1"
          >
            {busy && <Loader2 className="animate-spin" size={16} />}
            {primaryAction.label}
          </Button>
        </div>
      </div>
    </div>,
    document.body
  );
}

export function EmptyState({
  emoji = "🌱",
  icon,
  title,
  description,
  action,
}: {
  emoji?: string;
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[26px] border border-dashed border-line bg-paper/70 px-6 py-14 text-center">
      {icon ? (
        <div className="mb-4">{icon}</div>
      ) : (
        <div className="mb-4 text-5xl">{emoji}</div>
      )}
      <h3 className="font-display text-xl font-extrabold text-ink">{title}</h3>
      {description && <p className="mt-2 max-w-md text-sm leading-relaxed text-muted">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("animate-spin text-primary", className)} size={20} />;
}

/**
 * A full loading panel with a message. Used when a screen swaps its content
 * for a network request, so the user sees what is being prepared instead of an
 * empty area or a bare spinner.
 */
export function LoadingScreen({
  title,
  description,
  className,
}: {
  title: string;
  description?: string;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex min-h-[260px] flex-col items-center justify-center rounded-[26px] border border-line/70 bg-paper/80 px-6 py-12 text-center shadow-soft",
        className
      )}
    >
      <span className="flex h-16 w-16 items-center justify-center rounded-[24px] bg-primary-soft text-primary">
        <Spinner className="h-7 w-7" />
      </span>
      <p className="mt-4 font-display text-lg font-extrabold text-ink">{title}</p>
      {description && (
        <p className="mt-1.5 max-w-sm text-sm font-medium leading-relaxed text-muted">{description}</p>
      )}
      <span className="mt-5 flex items-center gap-1.5" aria-hidden="true">
        {[0, 1, 2].map((index) => (
          <span
            key={index}
            className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary/50"
            style={{ animationDelay: `${index * 140}ms` }}
          />
        ))}
      </span>
    </div>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  className,
}: {
  options: Array<{ value: T; label: ReactNode }>;
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div className={cn("inline-flex flex-wrap gap-1 rounded-xl border border-line bg-[#f4efe7] p-1", className)}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          aria-pressed={value === option.value}
          className={cn(
            "rounded-lg px-3 py-1.5 text-2xs font-extrabold outline-none transition-all focus-visible:ring-2 focus-visible:ring-primary/30",
            value === option.value
              ? "bg-paper text-primary shadow-sm ring-1 ring-primary/15"
              : "text-muted hover:bg-paper/70 hover:text-ink"
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export interface SelectOption {
  value: string;
  label: string;
  /** Optional square artwork shown before the label (topic icons). */
  icon?: string;
}

/** Diacritic-insensitive search so typing "su khoe" finds "Sức khỏe". */
function foldText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .trim();
}

/**
 * Filter dropdown. Native selects keep the OS chrome and cannot show artwork,
 * so the same options are rendered as a small listbox instead. Long lists
 * (topics) pass `searchable` to turn it into a type-ahead picker.
 */
export function Select({
  value,
  options,
  onChange,
  ariaLabel,
  size = "md",
  searchable = false,
  searchPlaceholder,
  emptyLabel,
  className,
}: {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  ariaLabel?: string;
  size?: "sm" | "md";
  /** Shows a search box inside the list and filters options as you type. */
  searchable?: boolean;
  searchPlaceholder?: string;
  emptyLabel?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const active = options.find((option) => option.value === value) ?? options[0];

  const filtered = useMemo(() => {
    if (!searchable || !query.trim()) return options;
    const term = foldText(query);
    return options.filter((option) => foldText(option.label).includes(term));
  }, [options, query, searchable]);

  const close = () => {
    setOpen(false);
    setQuery("");
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setQuery("");
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        setQuery("");
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  // Open the list at the current choice instead of the very top.
  useEffect(() => {
    if (!open || query) return;
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [open, query]);

  const face = (option: SelectOption | undefined) => (
    <>
      {option?.icon && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={option.icon} alt="" loading="lazy" className="h-6 w-6 shrink-0 rounded-lg object-cover" />
      )}
      <span className="min-w-0 truncate">{option?.label ?? ""}</span>
    </>
  );

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        type="button"
        onClick={() => {
          if (open) {
            close();
          } else {
            setQuery("");
            setOpen(true);
          }
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        className={cn(
          "flex w-full items-center gap-2 rounded-2xl border bg-cream px-3 text-left font-bold text-ink outline-none transition-all",
          size === "sm" ? "h-9 text-2xs" : "h-11 text-xs",
          open
            ? "border-primary/50 ring-4 ring-primary/10"
            : "border-line hover:border-primary/30 focus-visible:border-primary/40 focus-visible:ring-4 focus-visible:ring-primary/10"
        )}
      >
        {face(active)}
        <ChevronDown
          size={15}
          className={cn("ml-auto shrink-0 text-muted transition-transform duration-200", open && "rotate-180 text-primary")}
        />
      </button>

      {open && (
        <div className="animate-pop absolute inset-x-0 top-[calc(100%+0.4rem)] z-50 rounded-2xl border border-line bg-paper p-1.5 shadow-[0_22px_45px_-24px_rgba(57,38,112,0.45)]">
          {searchable && (
            <div className="relative mb-1.5 border-b border-line/70 pb-1.5">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
              <input
                ref={searchRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    const first = filtered[0];
                    if (first) {
                      onChange(first.value);
                      close();
                    }
                  }
                }}
                placeholder={searchPlaceholder ?? ariaLabel}
                aria-label={searchPlaceholder ?? ariaLabel}
                autoFocus
                className="block h-9 w-full rounded-xl border border-line bg-cream pl-8 pr-2.5 text-xs font-semibold text-ink outline-none placeholder:font-medium placeholder:text-muted/60 focus:border-primary/40 focus:ring-4 focus:ring-primary/10"
              />
            </div>
          )}

          <div
            ref={listRef}
            role="listbox"
            aria-label={ariaLabel}
            className="max-h-60 overflow-y-auto overscroll-contain"
          >
            {filtered.map((option) => {
              const selected = option.value === value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    onChange(option.value);
                    close();
                  }}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left text-xs font-bold transition-colors",
                    selected ? "bg-primary-soft text-primary" : "text-ink hover:bg-cream"
                  )}
                >
                  {face(option)}
                  <Check size={14} className={cn("ml-auto shrink-0", selected ? "opacity-100" : "opacity-0")} />
                </button>
              );
            })}

            {filtered.length === 0 && (
              <p className="px-2 py-3 text-center text-2xs font-bold text-muted">
                {emptyLabel ?? "—"}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Avatar image with an initials fallback: remote profile pictures can expire
 * or be blocked, and a broken <img> icon looks worse than the initials.
 */
export function AvatarContent({ src, fallback }: { src?: string; fallback: ReactNode }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    // A new account/picture deserves a fresh attempt.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFailed(false);
  }, [src]);

  if (!src || failed) return <>{fallback}</>;

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="h-full w-full object-cover"
    />
  );
}

export type CharInputState = "idle" | "correct" | "wrong";/**
 * CAPTCHA-style character boxes. The real input is transparent and covers the
 * boxes, so tapping anywhere focuses it and mobile keyboards keep working.
 */
export function CharInput({
  value,
  onChange,
  length,
  pattern,
  disabled = false,
  state = "idle",
  autoFocus = false,
  focusKey,
  submitOnEnter = true,
  onSubmit,
  revealed,
  label,
  className,
}: {
  value: string;
  onChange: (next: string) => void;
  /** Fillable box count. Derived from `pattern` when that is provided. */
  length?: number;
  /**
   * The full expected word. Spaces, hyphens and apostrophes are rendered as
   * fixed separators, so the learner only types the letters.
   */
  pattern?: string;
  disabled?: boolean;
  state?: CharInputState;
  autoFocus?: boolean;
  /** Changes whenever the question does, so the box grabs focus again. */
  focusKey?: string | number;
  submitOnEnter?: boolean;
  onSubmit?: () => void;
  /** Hint letters shown in the box at the given index. */
  revealed?: Record<number, string>;
  label?: string;
  className?: string;
}) {
  const tokens = useMemo(() => (pattern ? spellingTokens(pattern) : []), [pattern]);
  const fillCount = pattern ? tokens.filter((token) => token.fill).length : length ?? 0;
  const safeValue = pattern ? sanitizeSpellingInput(value) : value;
  const chars = safeValue.split("");
  const activeIndex = chars.length >= fillCount ? -1 : chars.length;
  const inputRef = useRef<HTMLInputElement>(null);

  // The same input is reused across questions, so the browser only honours
  // `autoFocus` on the first mount. Re-focusing whenever `focusKey` moves keeps
  // typing possible on every new question without an extra tap.
  useEffect(() => {
    if (!autoFocus || disabled) return;
    inputRef.current?.focus({ preventScroll: true });
  }, [autoFocus, disabled, focusKey]);

  /**
   * The boxes fill from left to right and are append-only. If a tap lands the
   * caret in the middle (or pressing an audio button re-focuses the field), the
   * next letter would be inserted in front of the answer instead of after it.
   * Snap the caret to the end on every way back into the field.
   */
  const moveCaretToEnd = () => {
    const input = inputRef.current;
    if (!input) return;
    const end = input.value.length;
    if (input.selectionStart !== end || input.selectionEnd !== end) {
      input.setSelectionRange(end, end);
    }
  };

  const boxTone = (index: number, filled: boolean) => {
    if (state === "correct" && filled) return "border-mint bg-mint-soft/50 text-[#178f86]";
    if (state === "wrong" && filled) return "border-coral bg-coral-soft/60 text-[#d95736]";
    if (revealed && revealed[index]) return "border-sun bg-sun-soft/70 text-[#a67800]";
    if (filled) return "border-primary bg-paper text-ink";
    return "border-line bg-cream/70 text-ink";
  };

  const renderBox = (index: number) => {
    const typed = chars[index] ?? "";
    const hint = revealed?.[index] ?? "";
    const shown = typed || hint;
    const isActive = index === activeIndex && !disabled && state === "idle";
    return (
      <span
        key={`box-${index}`}
        className={cn(
          "flex h-12 w-9 items-center justify-center rounded-xl border-b-4 font-display text-xl font-extrabold transition-all sm:h-14 sm:w-10 sm:text-2xl",
          boxTone(index, Boolean(shown)),
          isActive && "ring-4 ring-primary/15",
          hint && !typed && "opacity-80"
        )}
      >
        {shown ? (
          shown === " " ? (
            <span className="text-base text-muted/60">·</span>
          ) : (
            shown
          )
        ) : isActive ? (
          <span className="h-6 w-0.5 animate-pulse rounded-full bg-primary/70 sm:h-7" />
        ) : null}
      </span>
    );
  };

  // With a pattern, the row is token-by-token: fixed separators are drawn in
  // place and only letter tokens consume the learner's typed characters.
  let letterIndex = 0;
  const boxes = pattern
    ? tokens.map((token, tokenIndex) => {
        if (token.fill) return renderBox(letterIndex++);
        if (/\s/.test(token.char)) {
          return <span key={`sep-${tokenIndex}`} className="w-4 shrink-0 sm:w-5" />;
        }
        return (
          <span
            key={`sep-${tokenIndex}`}
            className="flex h-12 shrink-0 items-center justify-center px-0.5 font-display text-xl font-extrabold text-muted/70 sm:h-14 sm:text-2xl"
          >
            {token.char === "'" ? "’" : token.char}
          </span>
        );
      })
    : Array.from({ length: fillCount }).map((_, index) => renderBox(index));

  return (
    <div className={cn("relative", className)}>
      <div
        className={cn(
          "flex flex-wrap justify-center gap-1.5 sm:gap-2",
          state === "wrong" && "animate-shake"
        )}
        aria-hidden="true"
      >
        {boxes}
      </div>

      <input
        ref={inputRef}
        value={safeValue}
        onChange={(event) => {
          const next = pattern ? sanitizeSpellingInput(event.target.value) : event.target.value;
          onChange(next.slice(0, fillCount));
        }}
        onFocus={moveCaretToEnd}
        onClick={moveCaretToEnd}
        onPointerUp={moveCaretToEnd}
        onKeyDown={(event) => {
          if (event.key === "Enter" && submitOnEnter) {
            event.preventDefault();
            onSubmit?.();
          }
        }}
        disabled={disabled}
        autoFocus={autoFocus}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        inputMode="text"
        aria-label={label ?? "Spell the word"}
        className="absolute inset-0 h-full w-full cursor-text rounded-xl bg-transparent text-transparent opacity-0 outline-none"
      />
    </div>
  );
}
