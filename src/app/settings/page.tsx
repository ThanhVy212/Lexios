"use client";

import { useEffect, useState } from "react";
import {
  BookOpenText,
  Check,
  Database,
  Globe2,
  Info,
  Languages,
  Loader2,
  RotateCcw,
  Settings2,
  Trash2,
  Volume2,
  Zap,
} from "lucide-react";
import { useProgress, useSettings } from "@/components/providers";
import { Badge, Button, Card, ProgressBar, Segmented, Spinner } from "@/components/ui";
import { LANGUAGE_LABELS, type Language } from "@/lib/i18n";
import { speak } from "@/lib/audio";
import { useWordStats } from "@/lib/use-words";
import { syncVocabulary } from "@/app/settings/actions";

interface SeedStatus {
  dbConfigured: boolean;
  words: number;
}

const GOAL_OPTIONS = [20, 30, 50, 100];

export default function SettingsPage() {
  const { t, settings, updateSettings, language } = useSettings();
  const { resetProgress, progress, spelling } = useProgress();
  const { stats, loading: statsLoading } = useWordStats();
  const [seedStatus, setSeedStatus] = useState<SeedStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [seedMessage, setSeedMessage] = useState("");
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    fetch("/api/seed")
      .then((response) => response.json())
      .then((data: SeedStatus) => {
        setSeedStatus(data);
        setStatusLoading(false);
      })
      .catch(() => setStatusLoading(false));
  }, []);

  const seedDatabase = async () => {
    if (!window.confirm(t("settings.confirmSync"))) return;
    setSeeding(true);
    setSeedMessage("");
    const result = await syncVocabulary();
    if (result.ok) {
      setSeedMessage(t("settings.syncDone", { count: (result.seeded ?? 0).toLocaleString() }));
      setSeedStatus({ dbConfigured: true, words: result.total ?? 0 });
    } else {
      setSeedMessage(t("settings.syncFailed"));
    }
    setSeeding(false);
  };

  const testVoice = () => {
    speak("Hello! Welcome to Lexio. Let's learn vocabulary together.", {
      accent: settings.accent,
      rate: settings.rate,
    });
  };

  const learnedCount = Object.keys(progress.wordProgress).length;
  const totalWords = seedStatus?.words ?? stats?.total ?? 0;

  return (
    <div className="space-y-6">
      <header>
        <Badge tone="primary">
          <Settings2 size={12} /> {t("nav.settings")}
        </Badge>
        <h1 className="mt-3 font-display text-3xl font-extrabold text-ink sm:text-4xl">{t("settings.title")}</h1>
        <p className="mt-2 max-w-2xl text-sm font-medium text-muted">{t("settings.subtitle")}</p>
      </header>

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

        <Card className="p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <Database size={18} className="text-primary" />
            <h2 className="font-display text-lg font-extrabold text-ink">{t("settings.dataSource")}</h2>
          </div>
          <p className="mt-1 text-xs font-medium text-muted">{t("settings.dataDesc")}</p>
          {statusLoading ? (
            <div className="flex justify-center py-6"><Spinner /></div>
          ) : (
            <div className="mt-4 space-y-2">
              <div className="flex items-center justify-between rounded-2xl bg-cream/60 px-3.5 py-3">
                <span className="text-xs font-bold text-muted">MongoDB</span>
                <Badge tone={seedStatus?.dbConfigured ? "mint" : "sun"}>
                  {seedStatus?.dbConfigured ? t("settings.dbConnected") : t("settings.dbMissing")}
                </Badge>
              </div>
              <div className="flex items-center justify-between rounded-2xl bg-cream/60 px-3.5 py-3">
                <span className="text-xs font-bold text-muted">{t("settings.totalWords")}</span>
                <span className="text-sm font-extrabold text-ink">{totalWords.toLocaleString()}</span>
              </div>
              {seedStatus?.dbConfigured ? (
                <Button variant="outline" size="sm" onClick={seedDatabase} disabled={seeding} className="w-full">
                  {seeding ? <Loader2 size={14} className="animate-spin" /> : <Database size={14} />}
                  {seeding ? t("settings.syncing") : t("settings.syncButton")}
                </Button>
              ) : (
                <div className="rounded-2xl bg-sun-soft p-3 text-2xs font-semibold leading-relaxed text-[#8a6200]">
                  {t("settings.envHint")}
                </div>
              )}
              {seedMessage && <p className="text-xs font-bold text-primary">{seedMessage}</p>}
            </div>
          )}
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
