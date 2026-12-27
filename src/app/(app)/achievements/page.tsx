"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Eye, Loader2, Lock, ShieldCheck, Trophy } from "lucide-react";
import {
  preloadBadgeArt,
  progressLine,
  rarityLabelKey,
  rarityVars,
  useAchievements,
} from "@/components/achievements";
import { useSettings } from "@/components/providers";
import { Skeleton } from "@/components/skeletons";
import { Badge } from "@/components/ui";
import {
  GROUP_LABEL,
  GROUP_ORDER,
  badgeArt,
  isClaimable,
  type AchievementGroup,
  type AchievementState,
  type AchievementView,
} from "@/lib/achievements";
import { cn, percent } from "@/lib/utils";

/**
 * The collection screen: the whole catalogue as the kit's rarity-coloured
 * plates, grouped by family. The page itself keeps the app's own background —
 * only the plates (and the claim overlay) use the kit's dark art.
 *
 * A plate whose goal is reached keeps its locked artwork and shows a "Claim"
 * button — the unlock is only written when the learner presses it. Guests
 * browse the same gallery, always locked.
 *
 * The five-slot showcase lives in Settings, under the profile, so this screen
 * stays a pure catalogue.
 */

type Filter = "all" | AchievementGroup;

export default function AchievementsPage() {
  const { t, language } = useSettings();
  const { enabled, ready, states, catalogue, claim, viewAchievement } = useAchievements();
  const [filter, setFilter] = useState<Filter>("all");
  const [claiming, setClaiming] = useState("");

  const filters = useMemo(
    () => [
      { value: "all" as Filter, label: t("achievements.all") },
      ...GROUP_ORDER.map((group) => ({ value: group as Filter, label: t(GROUP_LABEL[group]) })),
    ],
    [t]
  );

  const totals = useMemo(() => {
    let claimed = 0;
    let claimable = 0;
    for (const def of catalogue) {
      const state = states[def.id];
      if (state?.unlockedAt) claimed += 1;
      else if (isClaimable(state)) claimable += 1;
    }
    return { claimed, claimable, total: catalogue.length };
  }, [states, catalogue]);

  const sections = useMemo(() => {
    const groups: AchievementGroup[] = filter === "all" ? GROUP_ORDER : [filter];
    return groups
      .map((group) => ({
        group,
        // The All-Star plate gets the hero card instead of a grid tile.
        items: catalogue.filter((def) => def.group === group && def.id !== "mythic-all-star"),
      }))
      .filter((section) => section.items.length > 0);
  }, [filter, catalogue]);

  const allStar = useMemo(
    () => catalogue.find((def) => def.id === "mythic-all-star"),
    [catalogue]
  );
  const allStarState = allStar ? states[allStar.id] : undefined;
  const showAllStar = Boolean(allStar) && (filter === "all" || filter === "special");

  const claimNow = async (id: string) => {
    setClaiming(id);
    await claim(id);
    setClaiming("");
  };

  return (
    <div className="space-y-6">
      <header>
        <Badge tone="primary">
          <Trophy size={12} /> {t("nav.achievements")}
        </Badge>
        <h1 className="mt-3 font-display text-3xl font-extrabold text-ink sm:text-4xl">
          {t("achievements.galleryTitle")}
        </h1>
        <p className="mt-2 max-w-2xl text-sm font-medium text-muted">{t("achievements.gallerySubtitle")}</p>
      </header>

      {showAllStar && allStar && (
        <article className="achv-allstar p-5 sm:p-7" style={rarityVars("mythic")}>
          <div className="relative z-10 flex flex-col items-center gap-5 text-center md:flex-row md:items-center md:gap-8 md:pl-[7%] md:text-left">
            <div className="grid h-36 w-36 shrink-0 place-items-center sm:h-44 sm:w-44 md:h-[11rem] md:w-[24%] md:max-w-[13.5rem]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={badgeArt(allStar.group, allStar.slug, Boolean(allStarState?.unlockedAt))}
                alt=""
                loading="lazy"
                className={cn(
                  "h-full w-full object-contain drop-shadow-[0_18px_32px_rgba(244,206,122,0.45)]",
                  !allStarState?.unlockedAt && !isClaimable(allStarState) && "opacity-70 grayscale"
                )}
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-center gap-2 md:justify-start">
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-2xs font-extrabold uppercase tracking-[0.14em]",
                    allStarState?.unlockedAt
                      ? "bg-[#f4ce7a]/15 text-[#f4ce7a]"
                      : isClaimable(allStarState)
                        ? "bg-[#f4ce7a] text-[#21172a]"
                        : "bg-white/10 text-[#8d96ad]"
                  )}
                >
                  {allStarState?.unlockedAt ? (
                    <ShieldCheck size={12} />
                  ) : isClaimable(allStarState) ? (
                    <Trophy size={12} />
                  ) : (
                    <Lock size={12} />
                  )}
                  {allStarState?.unlockedAt
                    ? t("achievements.mythicStatusOwned")
                    : isClaimable(allStarState)
                      ? t("achievements.mythicStatusReady")
                      : t("achievements.locked")}
                </span>
                <span className="rounded-full border border-[#685037]/70 bg-[#251f2e]/80 px-2.5 py-1 text-2xs font-extrabold uppercase tracking-[0.18em] text-[#c9a76a]">
                  {t(rarityLabelKey("mythic"))}
                </span>
              </div>

              <h2 className="mt-3 font-display text-2xl font-extrabold leading-tight text-[#f4ce7a] sm:text-3xl">
                {allStar.name[language]}
              </h2>
              <p className="mx-auto mt-2 max-w-xl text-sm font-semibold leading-relaxed text-[#b9c0d4] md:mx-0">
                {allStar.how[language]}
              </p>

              <div className="mx-auto mt-5 max-w-xl md:mx-0">
                <div className="flex items-center justify-between gap-3 text-2xs font-extrabold uppercase tracking-[0.14em] text-[#9aa4bd]">
                  <span>{t("achievements.mythicProgress")}</span>
                  <span className="text-[#f4ce7a]">
                    {percent(allStarState?.progress ?? 0, (allStarState?.target ?? allStar.target) || 1)}%
                  </span>
                </div>
                <div className="achv-allstar-bar mt-2">
                  <i
                    style={{
                      width: `${percent(allStarState?.progress ?? 0, (allStarState?.target ?? allStar.target) || 1)}%`,
                    }}
                  />
                </div>
                <p className="mt-2 text-2xs font-bold text-[#9aa4bd]">
                  {allStarState
                    ? progressLine(allStarState, allStar.unit, t)
                    : progressLine(
                        { id: allStar.id, progress: 0, target: allStar.target, completed: false, unlockedAt: "" },
                        allStar.unit,
                        t
                      )}
                </p>
              </div>

              <div className="mt-5 flex justify-center md:justify-start">
                {allStarState?.unlockedAt ? (
                  <button
                    type="button"
                    onClick={() => viewAchievement(allStar.id)}
                    data-mythic="view"
                    className="achv-mythic-btn min-h-[2.875rem] w-full max-w-[19rem] px-5 py-2.5 text-sm font-bold transition-transform active:scale-[0.98]"
                  >
                    <Eye size={14} className="mr-1.5 inline" /> {t("achievements.viewReplay")}
                  </button>
                ) : isClaimable(allStarState) ? (
                  <button
                    type="button"
                    onClick={() => void claimNow(allStar.id)}
                    onMouseEnter={() => preloadBadgeArt(allStar.group, allStar.slug, true)}
                    onFocus={() => preloadBadgeArt(allStar.group, allStar.slug, true)}
                    disabled={claiming === allStar.id}
                    data-mythic="claim"
                    className="achv-mythic-btn min-h-[2.875rem] w-full max-w-[19rem] px-5 py-2.5 text-sm font-bold transition-transform active:scale-[0.98] disabled:opacity-80"
                  >
                    {claiming === allStar.id && <Loader2 size={14} className="mr-1.5 inline animate-spin" />}
                    {t("achievements.claim")}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled
                    data-mythic="locked"
                    className="achv-mythic-btn min-h-[2.875rem] w-full max-w-[19rem] px-5 py-2.5 text-sm font-bold disabled:opacity-80"
                  >
                    <Lock size={14} className="mr-1.5 inline" /> {t("achievements.locked")}
                  </button>
                )}
              </div>
            </div>
          </div>

          <p className="relative z-10 mt-5 border-t border-white/10 pt-4 text-center text-2xs font-semibold leading-relaxed text-[#7c869f] md:text-left">
            {t("achievements.mythicFooter")}
          </p>
        </article>
      )}

      {!enabled && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-paper p-4">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-sun/15 text-sun">
            <Lock size={18} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-extrabold text-ink">{t("achievements.guestTitle")}</p>
            <p className="mt-0.5 text-xs font-medium leading-relaxed text-muted">
              {t("achievements.guestDesc")}
            </p>
          </div>
          <Link
            href="/signin?next=%2Fachievements"
            className="rounded-xl bg-primary px-3.5 py-2 text-xs font-extrabold text-white transition-transform active:scale-[0.98]"
          >
            {t("achievements.signInCta")}
          </Link>
        </div>
      )}

      <div>
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-2xs font-extrabold uppercase tracking-[0.14em] text-muted">
            {t("achievements.overall")}
          </p>
          <span className="ml-auto text-xs font-extrabold text-ink">
            {t("achievements.claimedCount", { done: totals.claimed, total: totals.total })}
          </span>
          {enabled && totals.claimable > 0 && (
            <span className="rounded-full bg-sun/20 px-2.5 py-1 text-2xs font-extrabold text-ink">
              {t("achievements.readyCount", { count: totals.claimable })}
            </span>
          )}
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line">
          <i
            className="block h-full rounded-full transition-[width] duration-700"
            style={{
              width: `${percent(totals.claimed, totals.total)}%`,
              background: "linear-gradient(90deg, #ffd36b, #ff7a59)",
            }}
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("achievements.all")}>
        {filters.map((option) => {
          const active = option.value === filter;
          return (
            <button
              key={option.value}
              type="button"
              onClick={() => setFilter(option.value)}
              aria-pressed={active}
              className={cn(
                "rounded-full px-3.5 py-2 text-xs font-extrabold transition-colors",
                active
                  ? "bg-primary text-white"
                  : "border border-line bg-paper text-muted hover:text-ink"
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      {!ready ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="achv-card space-y-3 p-4">
              <div className="flex items-center gap-3.5">
                <Skeleton className="h-16 w-16 rounded-2xl bg-[#1b2340]" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-3 w-2/3 bg-[#1b2340]" />
                  <Skeleton className="h-2.5 w-1/3 bg-[#1b2340]" />
                </div>
              </div>
              <Skeleton className="h-2.5 w-full bg-[#1b2340]" />
              <Skeleton className="h-9 w-full rounded-xl bg-[#1b2340]" />
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-8">
          {sections.map(({ group, items }) => (
            <section key={group} className="space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="font-display text-lg font-extrabold text-ink">
                  {t(GROUP_LABEL[group])}
                </h2>
                <span className="text-2xs font-extrabold text-muted">
                  {items.filter((def) => states[def.id]?.unlockedAt).length}/{items.length}
                </span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {items.map((def) => (
                  <AchievementPlate
                    key={def.id}
                    def={def}
                    state={states[def.id]}
                    busy={claiming === def.id}
                    onClaim={() => void claimNow(def.id)}
                    onView={() => viewAchievement(def.id)}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function AchievementPlate({
  def,
  state,
  busy,
  onClaim,
  onView,
}: {
  def: AchievementView;
  state: AchievementState | undefined;
  busy: boolean;
  onClaim: () => void;
  onView: () => void;
}) {
  const { t, language } = useSettings();
  const unlocked = Boolean(state?.unlockedAt);
  const claimable = isClaimable(state);
  const progress = state?.progress ?? 0;
  const target = state?.target ?? def.target;

  // The kit's buttons: a rarity gradient for the main action, a hairline
  // outline for everything secondary, and a flat grey for a locked plate.
  // Mythic plates swap these for the gold/dark plates of the mythic pack.
  const solid =
    "inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-sm font-bold text-[#06101c] transition-transform active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60";
  const outline =
    "inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-white/25 px-3 py-2.5 text-sm font-bold text-[#f3f5fb] transition-colors hover:bg-white/10";
  const mythic =
    "achv-mythic-btn inline-flex min-h-[2.625rem] flex-1 items-center justify-center gap-1.5 px-3 py-2.5 text-sm font-bold transition-transform active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-80";

  return (
    <article
      className="achv-card flex h-full flex-col gap-2.5 p-4"
      data-ready={claimable ? "true" : undefined}
      style={rarityVars(def.rarity)}
    >
      <div className="flex items-center gap-3.5">
        {/* The locked plate stays until the claim flips it over. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={badgeArt(def.group, def.slug, unlocked)}
          alt=""
          loading="lazy"
          className={cn("h-16 w-16 shrink-0 object-contain", !unlocked && !claimable && "opacity-70 grayscale")}
        />
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--c1)]">
            {t(rarityLabelKey(def.rarity))}
          </p>
          <h3 className="mt-0.5 text-base font-bold leading-snug text-[#f3f5fb]">{def.name[language]}</h3>
        </div>
      </div>

      <p className="text-xs leading-relaxed text-[#9aa4bd]">{def.how[language]}</p>

      {!unlocked && (
        <div className="space-y-1.5">
          <div className="achv-bar">
            <i style={{ width: `${percent(progress, target || 1)}%` }} />
          </div>
          <p className="text-3xs font-semibold text-[#9aa4bd]">
            {state ? progressLine(state, def.unit, t) : ""}
          </p>
        </div>
      )}

      <div className="mt-auto flex gap-2 pt-1">
        {unlocked ? (
          <button
            type="button"
            onClick={onView}
            className={def.mythic ? mythic : outline}
            data-mythic={def.mythic ? "view" : undefined}
          >
            <Eye size={13} /> {t("achievements.viewReplay")}
          </button>
        ) : claimable ? (
          <button
            type="button"
            onClick={onClaim}
            onMouseEnter={() => preloadBadgeArt(def.group, def.slug, true)}
            onFocus={() => preloadBadgeArt(def.group, def.slug, true)}
            disabled={busy}
            className={def.mythic ? mythic : solid}
            data-mythic={def.mythic ? "claim" : undefined}
            style={def.mythic ? undefined : { background: `linear-gradient(180deg, var(--c1), var(--c2))` }}
          >
            {busy && <Loader2 size={14} className="animate-spin" />}
            {t("achievements.claim")}
          </button>
        ) : def.mythic ? (
          <button type="button" disabled className={mythic} data-mythic="locked">
            <Lock size={13} /> {t("achievements.locked")}
          </button>
        ) : (
          <button
            type="button"
            disabled
            className="inline-flex flex-1 cursor-not-allowed items-center justify-center gap-1.5 rounded-xl bg-[#1b2340] px-3 py-2.5 text-sm font-bold text-[#6b7699]"
          >
            <Lock size={13} /> {t("achievements.locked")}
          </button>
        )}
      </div>
    </article>
  );
}
