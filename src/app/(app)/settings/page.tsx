"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  BookMarked,
  BookOpen,
  BookOpenText,
  Check,
  Globe2,
  GraduationCap,
  Info,
  Languages,
  Layers,
  LibraryBig,
  Loader2,
  LogIn,
  LogOut,
  RotateCcw,
  Settings2,
  Trash2,
  UserRound,
  Volume2,
  Zap,
} from "lucide-react";
import { useAuth, useProgress, useSettings } from "@/components/providers";
import { AvatarContent, Badge, Button, Card, ProgressBar, Segmented } from "@/components/ui";
import { LANGUAGE_LABELS, type Language } from "@/lib/i18n";
import { saveAccount } from "@/lib/api";
import { speak } from "@/lib/audio";
import type { CollectionScope } from "@/lib/types";
import { useWordStats } from "@/lib/use-words";
import { cn } from "@/lib/utils";

interface SeedStatus {
  dbConfigured: boolean;
  words: number;
}

const GOAL_OPTIONS = [20, 30, 50, 100];

export default function SettingsPage() {
  const { t, settings, updateSettings, language } = useSettings();
  const { resetProgress, progress, spelling } = useProgress();
  const { user, ready, setUser, signOut } = useAuth();
  const { stats, loading: statsLoading } = useWordStats();
  const [seedStatus, setSeedStatus] = useState<SeedStatus | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [name, setName] = useState(user?.name ?? "");
  const [savingName, setSavingName] = useState(false);
  const [nameSaved, setNameSaved] = useState(false);

  useEffect(() => {
    // Adopt the account name once the session probe resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setName(user?.name ?? "");
  }, [user?.name]);

  useEffect(() => {
    fetch("/api/seed")
      .then((response) => response.json())
      .then((data: SeedStatus) => {
        setSeedStatus(data);
      })
      .catch(() => {});
  }, []);

  const saveName = async (event: React.FormEvent) => {
    event.preventDefault();
    const next = name.trim();
    if (!next || savingName) return;
    setSavingName(true);
    setNameSaved(false);
    const updated = await saveAccount({ name: next }).catch(() => null);
    if (updated) setUser(updated);
    setNameSaved(Boolean(updated));
    setSavingName(false);
  };

  const testVoice = () => {
    speak("Hello! Welcome to Lexio. Let's learn vocabulary together.", {
      accent: settings.accent,
      rate: settings.rate,
    });
  };

  const learnedCount = Object.keys(progress.wordProgress).length;
  const totalWords = seedStatus?.words ?? stats?.total ?? 0;
  const collectionTiles: Array<{
    value: CollectionScope;
    label: string;
    hint: string;
    icon: typeof Layers;
    count: number;
  }> = [
    {
      value: "all",
      label: t("collection.all"),
      hint: t("collection.allHint"),
      icon: Layers,
      count: stats?.total ?? 0,
    },
    {
      value: "system",
      label: t("collection.system"),
      hint: t("collection.systemHint"),
      icon: LibraryBig,
      count: stats?.systemTotal ?? 0,
    },
    {
      value: "personal",
      label: t("collection.personal"),
      hint: t("collection.personalHint"),
      icon: BookMarked,
      count: stats?.personalTotal ?? 0,
    },
  ];
  const collectionGroups: Array<{
    key: string;
    title: string;
    icon: typeof Layers;
    value: CollectionScope;
    apply: (value: CollectionScope) => void;
  }> = [
    {
      key: "dictionary",
      title: t("settings.dictionarySource"),
      icon: BookOpen,
      value: settings.dictionaryCollection,
      apply: (value) => updateSettings({ dictionaryCollection: value }),
    },
    {
      key: "study",
      title: t("settings.studySource"),
      icon: GraduationCap,
      value: settings.studyCollection,
      apply: (value) => updateSettings({ studyCollection: value }),
    },
  ];

  return (
    <div className="space-y-6">
      <header>
        <Badge tone="primary">
          <Settings2 size={12} /> {t("nav.settings")}
        </Badge>
        <h1 className="mt-3 font-display text-3xl font-extrabold text-ink sm:text-4xl">{t("settings.title")}</h1>
        <p className="mt-2 max-w-2xl text-sm font-medium text-muted">{t("settings.subtitle")}</p>
      </header>

      {user && (
      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-primary-soft font-display text-lg font-extrabold text-primary">
            <AvatarContent
              src={user.avatar}
              fallback={(user.name || user.email || "?").slice(0, 2).toUpperCase()}
            />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-xl font-extrabold text-ink">{user.name}</h2>
              <Badge tone={user.provider === "google" ? "sky" : "primary"}>
                {t(user.provider === "google" ? "account.google" : "account.local")}
              </Badge>
              <Badge tone="mint">{t("account.signedIn")}</Badge>
            </div>
            <p className="truncate text-xs font-semibold text-muted">{user.email}</p>
            <p className="mt-0.5 text-2xs font-bold text-muted/80">
              {t("account.memberSince", {
                date: new Date(user.createdAt).toLocaleDateString(
                  language === "zh" ? "zh-CN" : language === "en" ? "en-US" : "vi-VN"
                ),
              })}
            </p>
          </div>
          <Button variant="outline" onClick={() => void signOut()}>
            <LogOut size={15} /> {t("account.signOut")}
          </Button>
        </div>

        <form onSubmit={saveName} className="mt-5 flex flex-col gap-2 sm:flex-row">
          <label className="flex-1">
            <span className="mb-1 block text-2xs font-extrabold uppercase tracking-[0.14em] text-muted">
              {t("account.displayName")}
            </span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={t("account.displayName")}
              maxLength={80}
              className="h-11 w-full rounded-2xl border border-line bg-cream px-3.5 text-sm font-semibold text-ink outline-none transition-all focus:border-primary/40 focus:bg-paper focus:ring-4 focus:ring-primary/10"
            />
          </label>
          <Button
            type="submit"
            className="mt-auto h-11"
            disabled={savingName || !name.trim() || name.trim() === user.name}
          >
            {savingName ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
            {t("account.save")}
          </Button>
        </form>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-2xs font-semibold text-muted">
          <span>{t("account.privateCollection")}</span>
        </div>
        {nameSaved && <p className="mt-1 text-xs font-bold text-primary">{t("account.saved")}</p>}
      </Card>
      )}

      {!user && ready && (
      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-primary-soft text-primary">
            <UserRound size={22} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-xl font-extrabold text-ink">{t("account.guestTitle")}</h2>
              <Badge tone="sun">{t("account.guestBadge")}</Badge>
            </div>
            <p className="mt-0.5 text-xs font-semibold text-muted">{t("account.guestDesc")}</p>
            <p className="mt-0.5 text-xs font-medium text-muted/80">{t("collection.guestNote")}</p>
          </div>
          <Link href="/signin?next=%2Fsettings">
            <Button>
              <LogIn size={15} /> {t("account.guestCta")}
            </Button>
          </Link>
        </div>
      </Card>
      )}

      {user && (
        <Card className="p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <Layers size={18} className="text-primary" />
            <h2 className="font-display text-lg font-extrabold text-ink">{t("settings.collections")}</h2>
          </div>
          <p className="mt-1 max-w-2xl text-xs font-medium leading-relaxed text-muted">
            {t("settings.collectionsDesc")}
          </p>
          <div className="mt-5 grid gap-5 lg:grid-cols-2">
            {collectionGroups.map((group) => {
              const GroupIcon = group.icon;
              return (
                <div key={group.key}>
                  <span className="mb-2 flex items-center gap-1.5 text-2xs font-extrabold uppercase tracking-[0.14em] text-muted">
                    <GroupIcon size={13} /> {group.title}
                  </span>
                  <div className="space-y-2">
                    {collectionTiles.map((tile) => {
                      const TileIcon = tile.icon;
                      const active = group.value === tile.value;
                      return (
                        <button
                          key={tile.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => group.apply(tile.value)}
                          className={cn(
                            "flex w-full items-center gap-3 rounded-2xl border-2 px-3 py-2.5 text-left transition-all",
                            active
                              ? "border-primary bg-primary-soft"
                              : "border-line bg-cream/60 hover:border-primary/30 hover:bg-cream"
                          )}
                        >
                          <span
                            className={cn(
                              "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors",
                              active ? "bg-primary text-white" : "bg-paper text-primary"
                            )}
                          >
                            <TileIcon size={19} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-2">
                              <span className="truncate text-xs font-extrabold text-ink">{tile.label}</span>
                              {!statsLoading && (
                                <span className="shrink-0 rounded-full bg-paper px-1.5 py-0.5 text-[10px] font-extrabold text-muted">
                                  {t("topics.wordsCount", { count: tile.count })}
                                </span>
                              )}
                            </span>
                            <span className="mt-0.5 block text-2xs font-semibold leading-snug text-muted">
                              {tile.hint}
                            </span>
                          </span>
                          {active && <Check size={16} className="shrink-0 text-primary" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <Globe2 size={18} className="text-primary" />
            <h2 className="font-display text-lg font-extrabold text-ink">{t("settings.appLanguage")}</h2>
          </div>
          <p className="mt-1 text-xs font-medium text-muted">{t("settings.languageDesc")}</p>
          <div className="mt-4 grid gap-2 sm:grid-cols-3">
            {(["vi", "en", "zh"] as Language[]).map((item) => (
              <button
                key={item}
                onClick={() => updateSettings({ language: item })}
                className={`flex items-center justify-between rounded-2xl border-2 px-3.5 py-3 text-left transition-all ${
                  language === item ? "border-primary bg-primary-soft" : "border-line bg-cream/60 hover:border-primary/30"
                }`}
              >
                <div>
                  <p className="text-sm font-extrabold text-ink">{LANGUAGE_LABELS[item]}</p>
                  <p className="text-2xs font-bold text-muted">{item.toUpperCase()}</p>
                </div>
                {language === item && <Check size={16} className="text-primary" />}
              </button>
            ))}
          </div>
        </Card>

        <Card className="p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <Volume2 size={18} className="text-primary" />
            <h2 className="font-display text-lg font-extrabold text-ink">{t("settings.voice")}</h2>
          </div>
          <p className="mt-1 text-xs font-medium text-muted">{t("settings.voiceDesc")}</p>
          <div className="mt-4">
            <Segmented
              options={[
                { value: "us", label: t("settings.voiceUS") },
                { value: "uk", label: t("settings.voiceUK") },
              ]}
              value={settings.accent}
              onChange={(value) => updateSettings({ accent: value as "us" | "uk" })}
            />
          </div>
          <div className="mt-5">
            <div className="mb-2 flex items-center justify-between text-xs font-extrabold text-muted">
              <span>{t("common.speed")}</span>
              <span className="text-ink">{settings.rate.toFixed(1)}x</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={1.2}
              step={0.1}
              value={settings.rate}
              onChange={(event) => updateSettings({ rate: Number(event.target.value) })}
              className="w-full accent-[#6c4cf1]"
            />
            <div className="mt-1 flex justify-between text-2xs font-bold text-muted">
              <span>{t("settings.speedSlow")}</span>
              <span>{t("settings.speedFast")}</span>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={testVoice} className="mt-4">
            <Volume2 size={14} /> {t("settings.testVoice")}
          </Button>
        </Card>

        <Card className="p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <Zap size={18} className="text-primary" />
            <h2 className="font-display text-lg font-extrabold text-ink">{t("settings.goal")}</h2>
          </div>
          <p className="mt-1 text-xs font-medium text-muted">
            {t("settings.goalDesc")} {t("settings.dailyGoalHint")}
          </p>
          <div className="mt-4">
            <Segmented
              options={GOAL_OPTIONS.map((value) => ({ value: String(value), label: t("settings.wordsPerDay", { count: value }) }))}
              value={String(settings.dailyGoal)}
              onChange={(value) => updateSettings({ dailyGoal: Number(value) })}
            />
          </div>
          <div className="mt-4 rounded-2xl bg-sun-soft p-3 text-xs font-bold leading-relaxed text-[#8a6200]">
            <BookOpenText size={13} className="mr-1 inline" /> {t("settings.goalSummary", { goal: settings.dailyGoal, learned: learnedCount })}
          </div>
          <div className="mt-3 rounded-2xl bg-cream/70 p-3">
            <div className="flex items-center justify-between text-xs font-extrabold text-muted">
              <span>{t("progress.spellingAccuracy")}</span>
              <span className="text-ink">{spelling.accuracy}%</span>
            </div>
            <ProgressBar value={spelling.correct} total={spelling.attempts || 1} className="mt-2" />
            <p className="mt-1 text-2xs font-bold text-muted">{t("settings.spellingNote")}</p>
          </div>
        </Card>

        
      </div>

      <Card className="border-coral/30 p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <Trash2 size={18} className="text-[#d95736]" />
          <h2 className="font-display text-lg font-extrabold text-ink">{t("settings.resetTitle")}</h2>
        </div>
        <p className="mt-1 max-w-2xl text-xs font-medium leading-relaxed text-muted">{t("settings.resetDesc")}</p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {!confirmReset ? (
            <Button variant="danger" onClick={() => setConfirmReset(true)}>
              <RotateCcw size={15} /> {t("settings.resetButton")}
            </Button>
          ) : (
            <>
              <span className="text-xs font-extrabold text-[#d95736]">{t("settings.resetConfirm")}</span>
              <Button
                variant="danger"
                size="sm"
                onClick={() => {
                  resetProgress();
                  setConfirmReset(false);
                }}
              >
                <Check size={14} /> {t("settings.confirmDelete")}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirmReset(false)}>
                {t("common.cancel")}
              </Button>
            </>
          )}
        </div>
      </Card>

      <Card className="bg-gradient-to-br from-[#211a36] to-[#3b2a6b] p-5 text-white sm:p-6">
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10">
            <Info size={22} className="text-sun" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-display text-lg font-extrabold">{t("settings.tagline")}</p>
            <p className="text-xs font-semibold text-white/60">
              {statsLoading && !seedStatus
                ? "…"
                : t("settings.collectionLine", {
                    words: totalWords.toLocaleString(),
                    examples: (stats?.withExamples ?? 0).toLocaleString(),
                    translations: (stats?.withTranslations ?? 0).toLocaleString(),
                  })}
            </p>
          </div>
          <div className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-extrabold text-white/80">
            <Languages size={13} /> {LANGUAGE_LABELS[language]}
          </div>
        </div>
      </Card>
    </div>
  );
}
