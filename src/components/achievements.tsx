"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { ChevronRight, Plus, X } from "lucide-react";
import { playSfx } from "@/lib/audio";
import { readCache, writeCache } from "@/lib/offline-db";
import { PROGRESS_RESET_EVENT, useAuth, useProgress, useSettings } from "@/components/providers";
import {
  claimAchievementOnServer,
  fetchAchievements,
  logGameSessionOnServer,
  saveAchievementShowcase,
  type AchievementSnapshot,
} from "@/lib/api";
import {
  ACHIEVEMENT_VIEWS,
  ACHIEVEMENTS,
  EMPTY_GAME_PROGRESS,
  RARITY_STYLES,
  SHOWCASE_LIMIT,
  badgeArt,
  evaluateAchievements,
  isClaimable,
  type AchievementDef,
  type AchievementInput,
  type AchievementRarity,
  type AchievementState,
  type AchievementView,
  type GameMode,
  type GameProgress,
} from "@/lib/achievements";
import { cn } from "@/lib/utils";

/**
 * The achievement collection of the signed-in account.
 *
 * Goals are never "granted": this provider only recomputes how far every plate
 * has come (from the local progress plus the per-mode game record) and reports
 * which ones are ready. `claim` is the single write, and it asks the server to
 * re-check the goal before it records the unlock.
 *
 * Guests browse the same catalogue, always at zero: nothing studied without an
 * account is counted, so the plates stay locked until they sign in.
 */

const SEEN_PREFIX = "lexio.achievements.seen.";

function seenKey(userId: string) {
  return `${SEEN_PREFIX}${userId}`;
}

/** Plates already announced in this browser, so a toast never repeats. */
function readSeen(userId: string): Set<string> {
  if (!userId || typeof window === "undefined") return new Set();
  try {
    const raw = localStorage.getItem(seenKey(userId));
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

function writeSeen(userId: string, ids: Set<string>) {
  if (!userId) return;
  try {
    localStorage.setItem(seenKey(userId), JSON.stringify([...ids]));
  } catch {
    // Storage is a convenience only; the collection itself lives on the server.
  }
}

function toUnlockedMap(states: Record<string, AchievementState> | undefined): Record<string, string> {
  const map: Record<string, string> = {};
  for (const [id, state] of Object.entries(states ?? {})) {
    if (state?.unlockedAt) map[id] = state.unlockedAt;
  }
  return map;
}

function indexStates(list: AchievementState[]): Record<string, AchievementState> {
  const map: Record<string, AchievementState> = {};
  for (const state of list) map[state.id] = state;
  return map;
}

const preloadedArt = new Set<string>();

/** Warms the browser image cache for an achievement plate before the celebration mounts. */
export function preloadBadgeArt(group: AchievementView["group"], slug: string, unlocked = true) {
  if (typeof window === "undefined") return;
  const src = badgeArt(group, slug, unlocked);
  if (preloadedArt.has(src)) return;
  preloadedArt.add(src);
  const img = new window.Image();
  img.src = src;
}

/** The kit's rarity palette, handed to CSS as --c1/--c2. */
export function rarityVars(rarity: AchievementRarity): CSSProperties {
  const style = RARITY_STYLES[rarity];
  return { "--c1": style.light, "--c2": style.deep, "--glow": style.glow } as CSSProperties;
}

/** No history at all: every plate reads 0 of its target. */
const GUEST_INPUT: AchievementInput = {
  logs: {},
  wordProgress: {},
  games: EMPTY_GAME_PROGRESS,
  dailyGoal: 1,
};

interface AchievementsContextValue {
  /** Achievements belong to an account; guests only browse them. */
  enabled: boolean;
  ready: boolean;
  states: Record<string, AchievementState>;
  /** The effective catalogue: admin edits and hidden plates already applied. */
  catalogue: AchievementView[];
  claim: (id: string) => Promise<boolean>;
  reportGameSession: (mode: GameMode, correct: number, wrong: number, completed: boolean) => void;
  /** Goal just reached, waiting for the "complete" toast. */
  notice: AchievementView | null;
  dismissNotice: () => void;
  /** Plate just claimed, shown in the full-screen celebration. */
  celebration: AchievementView | null;
  /** Fresh claim, or a claimed plate opened again from the collection. */
  celebrationMode: "claim" | "view";
  /** Re-opens a claimed plate in the same unlock stage. */
  viewAchievement: (id: string) => void;
  /** Claimed ids on show in the profile, in slot order. */
  showcase: string[];
  /** Adds or removes a plate from the five showcase slots. */
  toggleShowcase: (id: string) => "added" | "removed" | "full" | "locked";
  dismissCelebration: () => void;
}

const AchievementsContext = createContext<AchievementsContextValue | null>(null);

export function AchievementsProvider({ children }: { children: ReactNode }) {
  const { user, ready: authReady } = useAuth();
  const { settings, t } = useSettings();
  const { progress, logGameRound } = useProgress();
  const userId = user?.id ?? "";
  const enabled = Boolean(userId);

  const [unlocked, setUnlocked] = useState<Record<string, string>>({});
  const [games, setGames] = useState<GameProgress>(EMPTY_GAME_PROGRESS);
  const [showcase, setShowcase] = useState<string[]>([]);
  const [catalogue, setCatalogue] = useState<AchievementView[]>(ACHIEVEMENT_VIEWS);
  const [showcaseToast, setShowcaseToast] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [seen, setSeen] = useState<Set<string>>(() => new Set());
  const [notices, setNotices] = useState<string[]>([]);
  const [celebration, setCelebration] = useState<{ id: string; mode: "claim" | "view" } | null>(null);
  const announced = useRef<Set<string>>(new Set());

  // Guests are only guests once the session probe answered — otherwise a
  // signed-in load would flash the locked, guest version of the collection.
  const ready = authReady && loaded;

  const applySnapshot = useCallback(
    (snapshot: AchievementSnapshot, persist = false) => {
      setUnlocked(toUnlockedMap(snapshot.states));
      setGames(snapshot.games ?? EMPTY_GAME_PROGRESS);
      setShowcase(Array.isArray(snapshot.showcase) ? snapshot.showcase : []);
      if (Array.isArray(snapshot.catalogue) && snapshot.catalogue.length) {
        setCatalogue(snapshot.catalogue);
      }
      if (persist && userId) {
        void writeCache(userId, "achievements", snapshot);
      }
    },
    [userId]
  );

  useEffect(() => {
    let alive = true;
    /* eslint-disable react-hooks/set-state-in-effect */
    setLoaded(false);
    setNotices([]);
    setCelebration(null);
    announced.current = new Set();
    if (!userId) {
      setUnlocked({});
      setGames(EMPTY_GAME_PROGRESS);
      setShowcase([]);
      setCatalogue(ACHIEVEMENT_VIEWS);
      setSeen(new Set());
      setLoaded(true);
      return () => {
        alive = false;
      };
    }
    setSeen(readSeen(userId));
    /* eslint-enable react-hooks/set-state-in-effect */

    // Start the network fetch and the device cache read together so a returning
    // learner sees their collection immediately instead of waiting on the API.
    const probe = fetchAchievements()
      .then((snapshot) => ({ ok: true as const, snapshot }))
      .catch(() => ({ ok: false as const }));

    void (async () => {
      const cached = await readCache<AchievementSnapshot>(userId, "achievements");
      if (!alive) return;
      if (cached && cached.states) {
        applySnapshot(cached, false);
        setLoaded(true);
      }

      const result = await probe;
      if (!alive) return;
      if (result.ok) {
        applySnapshot(result.snapshot, true);
      }
      setLoaded(true);
    })();
    return () => {
      alive = false;
    };
  }, [userId, applySnapshot]);

  // A progress reset also clears the earned plates: refetch, and forget what was
  // already announced so a plate can be celebrated again when it comes back.
  useEffect(() => {
    if (!userId) return;
    const reload = () => {
      writeSeen(userId, new Set());
      setSeen(new Set());
      announced.current = new Set();
      fetchAchievements()
        .then((snapshot) => applySnapshot(snapshot, true))
        .catch(() => {
          // The next page load reads the reset collection anyway.
        });
    };
    window.addEventListener(PROGRESS_RESET_EVENT, reload);
    return () => window.removeEventListener(PROGRESS_RESET_EVENT, reload);
  }, [userId, applySnapshot]);

  /**
   * The evaluation needs the code definitions, because each goal owns a measure
   * function. The snapshot's catalogue supplies the admin edits, so the defs are
   * rebuilt with the effective text, target and rarity first — a hidden plate
   * then disappears from the mythic counts as well.
   */
  const effectiveDefs = useMemo<AchievementDef[]>(() => {
    if (!catalogue.length) return ACHIEVEMENTS;
    const byId = new Map(catalogue.map((view) => [view.id, view]));
    const list: AchievementDef[] = [];
    for (const def of ACHIEVEMENTS) {
      const view = byId.get(def.id);
      if (!view) continue;
      if ("target" in def) {
        list.push({
          ...def,
          name: view.name,
          how: view.how,
          target: view.target,
          rarity: view.rarity === "mythic" ? def.rarity : (view.rarity as typeof def.rarity),
        });
      } else {
        list.push({ ...def, name: view.name, how: view.how });
      }
    }
    return list;
  }, [catalogue]);

  // Guests see the whole catalogue, but with zero progress and no claims.
  const guestStates = useMemo(
    () => indexStates(evaluateAchievements(GUEST_INPUT, {}, effectiveDefs)),
    [effectiveDefs]
  );

  const states = useMemo(() => {
    if (!enabled) return guestStates;
    return indexStates(
      evaluateAchievements(
        {
          logs: progress.logs,
          wordProgress: progress.wordProgress,
          games,
          dailyGoal: settings.dailyGoal,
        },
        unlocked,
        effectiveDefs
      )
    );
  }, [
    enabled,
    guestStates,
    effectiveDefs,
    progress.logs,
    progress.wordProgress,
    games,
    settings.dailyGoal,
    unlocked,
  ]);

  const viewMap = useMemo(
    () => new Map(catalogue.map((view) => [view.id, view])),
    [catalogue]
  );

  // A plate becomes toastable the moment its goal is reached; the announcement
  // is remembered so it survives reloads without ever repeating.
  useEffect(() => {
    if (!ready || !enabled) return;
    const fresh = catalogue.filter((def) => {
      if (announced.current.has(def.id) || seen.has(def.id)) return false;
      return isClaimable(states[def.id]);
    });
    if (!fresh.length) return;

    for (const def of fresh) announced.current.add(def.id);
    setSeen((current) => {
      const next = new Set(current);
      for (const def of fresh) next.add(def.id);
      writeSeen(userId, next);
      return next;
    });
    setNotices((current) => [...current, ...fresh.map((def) => def.id)]);
    playSfx("achivement-receive");
  }, [catalogue, states, ready, enabled, seen, userId]);

  const claim = useCallback(
    async (id: string) => {
      if (!userId) return false;
      const def = viewMap.get(id);
      if (def) preloadBadgeArt(def.group, def.slug, true);
      const reply = await claimAchievementOnServer(id).catch(() => null);
      if (reply?.states) applySnapshot(reply, true);
      if (!reply?.claimed) return false;
      announced.current.add(id);
      setNotices((current) => current.filter((item) => item !== id));
      setCelebration({ id, mode: "claim" });
      playSfx("achivement-receive");
      return true;
    },
    [userId, viewMap, applySnapshot]
  );

  /** Opening a claimed plate again only shows it; nothing is written. */
  const viewAchievement = useCallback(
    (id: string) => {
      if (!states[id]?.unlockedAt) return;
      setCelebration({ id, mode: "view" });
    },
    [states]
  );

  /**
   * The profile showcase holds at most five claimed plates. The order of
   * `showcase` is the slot order, so a new pick always lands in the first free
   * slot. The store re-validates the list, so the reply is the source of truth.
   */
  const toggleShowcase = useCallback(
    (id: string): "added" | "removed" | "full" | "locked" => {
      if (!userId || !states[id]?.unlockedAt) return "locked";
      const pinned = showcase.includes(id);
      const next = pinned
        ? showcase.filter((item) => item !== id)
        : showcase.length >= SHOWCASE_LIMIT
          ? null
          : [...showcase, id];
      if (!next) {
        setShowcaseToast(true);
        return "full";
      }

      setShowcase(next);
      saveAchievementShowcase(next)
        .then((reply) => {
          if (Array.isArray(reply?.showcase)) setShowcase(reply.showcase);
        })
        .catch(() => {
          // Keep the previous slots; the next snapshot read restores them.
          setShowcase(showcase);
        });
      return pinned ? "removed" : "added";
    },
    [userId, states, showcase]
  );

  // The sixth pick has nowhere to go, so the screen says why nothing happened.
  useEffect(() => {
    if (!showcaseToast) return;
    const timer = window.setTimeout(() => setShowcaseToast(false), 2800);
    return () => window.clearTimeout(timer);
  }, [showcaseToast]);

  const reportGameSession = useCallback(
    (mode: GameMode, correct: number, wrong: number, completed: boolean) => {
      // Unfinished rounds never reach the game record; their answers already
      // went to the study calendar through `logPractice`.
      if (!userId || !completed || correct + wrong <= 0) return;
      logGameRound();
      logGameSessionOnServer(mode, correct, wrong, completed)
        .then((reply) => {
          if (reply?.states) applySnapshot(reply, true);
        })
        .catch(() => {
          // The round still counts locally; the next snapshot read catches up.
        });
    },
    [userId, logGameRound, applySnapshot]
  );

  const dismissNotice = useCallback(() => setNotices((current) => current.slice(1)), []);
  const dismissCelebration = useCallback(() => setCelebration(null), []);

  const notice = useMemo(() => {
    const id = notices[0];
    return id ? viewMap.get(id) ?? null : null;
  }, [notices, viewMap]);

  const celebrationDef = celebration ? viewMap.get(celebration.id) ?? null : null;
  const celebrationMode = celebration?.mode ?? "claim";

  const value = useMemo(
    () => ({
      enabled,
      ready,
      states,
      catalogue,
      claim,
      reportGameSession,
      notice,
      dismissNotice,
      celebration: celebrationDef,
      celebrationMode,
      viewAchievement,
      showcase,
      toggleShowcase,
      dismissCelebration,
    }),
    [
      enabled,
      ready,
      states,
      catalogue,
      claim,
      reportGameSession,
      notice,
      dismissNotice,
      celebrationDef,
      celebrationMode,
      viewAchievement,
      showcase,
      toggleShowcase,
      dismissCelebration,
    ]
  );

  return (
    <AchievementsContext.Provider value={value}>
      {children}
      {/* The kit's toast, reused for the one message the showcase can produce. */}
      {showcaseToast && (
        <div className="pointer-events-none fixed inset-x-3 bottom-24 z-[65] flex justify-center lg:inset-x-auto lg:bottom-6 lg:right-6">
          <div
            role="status"
            className="animate-fade-up rounded-xl border border-[#34406a] bg-[#1b2340] px-4 py-2.5 text-sm font-semibold text-[#f3f5fb] shadow-[0_18px_40px_-20px_rgba(0,0,0,0.88)]"
          >
            {t("achievements.showcaseFull")}
          </div>
        </div>
      )}
    </AchievementsContext.Provider>
  );
}

export function useAchievements() {
  const context = useContext(AchievementsContext);
  if (!context) throw new Error("useAchievements must be used inside AchievementsProvider");
  return context;
}

/* ---------------------------------------------------------------- the pieces */

/** Translation keys for the counter behind every progress bar. */
export function unitLabelKey(unit: AchievementView["unit"]) {
  return `achievements.unit.${unit}`;
}

export function rarityLabelKey(rarity: AchievementView["rarity"]) {
  return `achievements.rarity.${rarity}`;
}

/** The "23/100 words" line of a plate. */
export function progressLine(state: AchievementState, unit: AchievementView["unit"], t: (key: string) => string) {
  return `${state.progress}/${state.target} ${t(unitLabelKey(unit))}`;
}

/**
 * Toast for a finished goal. It shows the locked plate on purpose: the badge is
 * only turned over once the learner claims it on the collection screen.
 */
export function AchievementToaster() {
  const { notice, dismissNotice } = useAchievements();
  const { t, language } = useSettings();

  // The queue moves on by itself; the claim itself always waits on the screen.
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(dismissNotice, 7000);
    return () => window.clearTimeout(timer);
  }, [notice, dismissNotice]);

  if (!notice) return null;

  const style = RARITY_STYLES[notice.rarity];
  return (
    <div className="pointer-events-none fixed inset-x-3 bottom-24 z-[60] flex justify-center lg:inset-x-auto lg:bottom-6 lg:right-6 lg:justify-end">
      <div
        role="status"
        className="animate-fade-up pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl border border-[#232b45] border-l-4 bg-[#111729] p-3.5 text-[#f3f5fb] shadow-[0_18px_50px_-24px_rgba(0,0,0,0.85)]"
        style={{ borderLeftColor: style.light }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={badgeArt(notice.group, notice.slug, false)} alt="" className="h-14 w-14 shrink-0 object-contain" />
        <div className="min-w-0 flex-1">
          <p className="text-3xs font-extrabold uppercase tracking-[0.12em]" style={{ color: style.light }}>
            {t("achievements.completed")}
          </p>
          <p className="truncate text-sm font-extrabold text-white">{notice.name[language]}</p>
          <Link
            href="/achievements"
            onClick={dismissNotice}
            className="mt-1 inline-flex items-center gap-1 text-2xs font-extrabold text-[#5cc8ff] hover:underline"
          >
            {t("achievements.claimNow")} <ChevronRight size={12} />
          </Link>
        </div>
        <button
          type="button"
          onClick={dismissNotice}
          aria-label={t("common.close")}
          className="shrink-0 rounded-lg p-1 text-[#9aa4bd] transition-colors hover:text-white"
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
}

/**
 * The kit's "case": five profile slots, filled in the order they were picked.
 * Shared by the collection screen and the Settings card so both read the same
 * state and use the same dark showcase art.
 */
export function AchievementShowcase({ className }: { className?: string }) {
  const { showcase, toggleShowcase, viewAchievement, catalogue } = useAchievements();
  const { t, language } = useSettings();
  const byId = useMemo(() => new Map(catalogue.map((view) => [view.id, view])), [catalogue]);

  return (
    <section
      className={cn("achv-case rounded-[24px] p-4", className)}
      aria-label={t("achievements.showcaseCase")}
      data-all-star={showcase.includes("mythic-all-star") ? "true" : undefined}
    >
      <div className="flex items-center justify-between gap-2 text-sm font-bold text-ink">
        <span>{t("achievements.showcaseCase")}</span>
        <span className="text-xs font-extrabold text-[#a67800]">
          {t("achievements.showcaseCount", { count: showcase.length, total: SHOWCASE_LIMIT })}
        </span>
      </div>
      <p className="mt-1 text-2xs font-medium leading-relaxed text-muted">
        {t("achievements.showcaseDesc")}
      </p>
      <div className="mt-3 grid grid-cols-5 gap-1.5 sm:gap-2">
        {Array.from({ length: SHOWCASE_LIMIT }, (_, index) => {
          const def = showcase[index] ? byId.get(showcase[index]) : undefined;
          if (!def) {
            return (
              <div key={`slot-${index}`} className="achv-slot aspect-[3/4]">
                <Plus size={15} />
                <span className="text-3xs font-semibold leading-tight">
                  {t("achievements.showcaseSlot", { index: index + 1 })}
                </span>
              </div>
            );
          }

          return (
            <div
              key={def.id}
              data-filled="true"
              style={rarityVars(def.rarity)}
              className="achv-slot aspect-[3/4]"
            >
              <button
                type="button"
                onClick={() => viewAchievement(def.id)}
                title={def.name[language]}
                className="flex h-full w-full flex-col items-center justify-center gap-1 rounded-lg px-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={badgeArt(def.group, def.slug, true)}
                  alt=""
                  loading="lazy"
                  className="h-8 w-8 object-contain sm:h-11 sm:w-11"
                />
                <span className="line-clamp-2 text-3xs font-semibold leading-tight">{def.name[language]}</span>
              </button>
              <button
                type="button"
                onClick={() => toggleShowcase(def.id)}
                aria-label={t("achievements.showcaseRemove")}
                title={t("achievements.showcaseRemove")}
                className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-black/60 text-white transition-colors hover:bg-black/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
              >
                <X size={11} />
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/**
 * Full-screen claim/earned screen, built from
 * `public/assets/achievement-collection/achivement-kit.html`: rarity colours
 * ride in as `--c1/--c2`, the badge lands with the kit's own motion, and the
 * two actions mirror the kit's claim/view split.
 */
export function AchievementCelebration() {
  const { celebration, celebrationMode, states, dismissCelebration } = useAchievements();
  const router = useRouter();

  if (!celebration) return null;

  return (
    <AchievementCelebrationOverlay
      def={celebration}
      mode={celebrationMode}
      goalTarget={states[celebration.id]?.target}
      claimedAt={states[celebration.id]?.unlockedAt}
      onClose={dismissCelebration}
      onPrimary={() => {
        dismissCelebration();
        if (celebrationMode !== "view") router.push("/achievements");
      }}
    />
  );
}

/**
 * The claim/earned screen without the provider around it, so the admin console
 * can replay exactly what a learner sees. `AchievementCelebration` supplies the
 * live state; the admin manager supplies a row of the catalogue.
 */
export function AchievementCelebrationOverlay({
  def,
  mode,
  goalTarget,
  claimedAt = "",
  onClose,
  onPrimary,
}: {
  def: AchievementView;
  mode: "claim" | "view";
  goalTarget?: number;
  claimedAt?: string;
  onClose: () => void;
  onPrimary?: () => void;
}) {
  const { t, language } = useSettings();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previous;
    };
  }, [onClose]);

  const style = RARITY_STYLES[def.rarity];
  const replaying = mode === "view";
  const mythic = def.rarity === "mythic";
  const kicker = replaying ? t("achievements.viewKicker") : t("achievements.unlockedKicker");
  // Mythic plates count other plates, so their goal only exists in the snapshot.
  const target = goalTarget ?? def.target;
  const goal = t("achievements.goalLine", {
    target,
    unit: t(unitLabelKey(def.unit)),
  });
  // A replay is also where the learner reads back when the plate was earned.
  const claimedLine =
    replaying && claimedAt
      ? t("achievements.claimedOn", {
          date: new Date(claimedAt).toLocaleDateString(
            language === "zh" ? "zh-CN" : language === "en" ? "en-US" : "vi-VN"
          ),
        })
      : "";

  // A fresh claim leads to the collection; a replay only closes. Pinning to the
  // profile lives in Settings, next to the showcase itself.
  const primaryLabel = replaying ? t("common.close") : t("achievements.viewCollection");
  const primary = onPrimary ?? onClose;

  return (
    <div
      className="achv-overlay"
      data-mythic={mythic ? "true" : undefined}
      role="dialog"
      aria-modal="true"
      aria-label={kicker}
      style={rarityVars(def.rarity)}
      onClick={onClose}
    >
      <div className="achv-rays" aria-hidden="true" />

      <div
        className={cn(
          "flex w-full flex-col items-center",
          mythic ? "max-w-xl" : "max-w-lg"
        )}
        onClick={(event) => event.stopPropagation()}
      >
        {mythic ? (
          /* The mythic pack's claim screen: kicker, badge over the star field,
             one gold action and the rarity note. No secondary button, so the
             screen stays the single decision the mockup asks for. */
          <>
            <p className="text-2xs font-extrabold uppercase tracking-[0.22em] text-[#c9a76a]">
              {kicker}
            </p>

            <div className="achv-bigbadge my-5 h-[10.5rem] w-[8.5rem] shrink-0 sm:my-6 sm:h-[13rem] sm:w-[10.5rem]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={badgeArt(def.group, def.slug, true)}
                alt={def.name[language]}
                className="h-full w-full object-contain"
              />
            </div>

            <span className="rounded-full border border-[#685037]/70 bg-[#251f2e]/80 px-3 py-1 text-2xs font-extrabold uppercase tracking-[0.2em] text-[#c9a76a]">
              {t(rarityLabelKey(def.rarity))}
            </span>
            <h2 className="mt-3 font-display text-3xl font-extrabold leading-tight text-[#f4ce7a] sm:text-4xl">
              {def.name[language]}
            </h2>
            <p className="mt-2.5 max-w-[36ch] text-sm font-semibold leading-relaxed text-[#b9c0d4]">
              {def.how[language]}
            </p>
            {claimedLine && (
              <p className="mt-3 text-2xs font-bold uppercase tracking-[0.12em] text-[#8d96ad]">
                {claimedLine}
              </p>
            )}

            <button
              type="button"
              onClick={primary}
              data-mythic={replaying ? "view" : "claim"}
              className="achv-mythic-btn mt-7 min-h-[3.5rem] w-full max-w-[24rem] px-5 py-3.5 text-sm font-bold transition-transform active:scale-[0.98]"
            >
              {primaryLabel}
            </button>

            <p className="mt-4 max-w-[34ch] text-2xs font-semibold leading-relaxed text-[#7c869f]">
              {t("achievements.mythicFooter")}
            </p>
          </>
        ) : (
          <>
            <p className="text-sm font-bold tracking-wide text-[var(--c1)]">{kicker}</p>

            <div className="achv-bigbadge my-6 h-[12rem] w-[10.5rem] shrink-0 sm:my-7 sm:h-[15rem] sm:w-[13rem]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={badgeArt(def.group, def.slug, true)}
                alt={def.name[language]}
                className="h-full w-full object-contain"
              />
            </div>

            <p className="text-2xs font-extrabold uppercase tracking-[0.14em] text-[var(--c1)]">
              {t(rarityLabelKey(def.rarity))}
            </p>
            <h2 className="mt-2.5 font-display text-2xl font-extrabold text-white sm:text-3xl">
              {def.name[language]}
            </h2>
            <p className="mt-2 max-w-[34ch] text-sm leading-relaxed text-[#9aa4bd]">
              {def.how[language]}
            </p>

            <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
              <p className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-bold text-white/90">{goal}</p>
              {claimedLine && (
                <p className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-bold text-white/70">
                  {claimedLine}
                </p>
              )}
            </div>

            <div className="mt-7 flex w-full max-w-[380px] flex-col gap-2.5 sm:flex-row">
              {/* The kit's primary button carries the rarity gradient itself. */}
              <button
                type="button"
                onClick={primary}
                className="flex-1 rounded-2xl px-5 py-3.5 text-sm font-bold text-[#06101c] shadow-[0_8px_24px_-6px_var(--glow)] transition-transform active:scale-[0.98]"
                style={{ background: `linear-gradient(180deg, ${style.light}, ${style.deep})` }}
              >
                {primaryLabel}
              </button>
              {!replaying && (
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 rounded-2xl border-[1.5px] border-white/25 px-5 py-3.5 text-sm font-bold text-white transition-colors hover:bg-white/10"
                >
                  {t("achievements.continue")}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
