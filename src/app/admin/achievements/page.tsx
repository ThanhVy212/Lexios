"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  Award,
  Eye,
  Loader2,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import {
  AchievementCelebrationOverlay,
  rarityLabelKey,
  rarityVars,
  unitLabelKey,
} from "@/components/achievements";
import { useAuth, useSettings } from "@/components/providers";
import { Skeleton } from "@/components/skeletons";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Modal,
  Segmented,
  Select,
} from "@/components/ui";
import {
  fetchAdminAchievements,
  restoreAdminAchievement,
  updateAdminAchievement,
} from "@/lib/api";
import {
  GROUP_LABEL,
  GROUP_ORDER,
  badgeArt,
  type AchievementGroup,
  type AchievementRarity,
  type AdminAchievement,
} from "@/lib/achievements";
import { cn } from "@/lib/utils";

/**
 * The achievement manager. Definitions (the metric behind a plate) live in code,
 * so this screen edits the presentation — the three languages, the target and
 * the rarity — and hides a plate with a soft delete that keeps every claim.
 */

type Filter = "all" | "edited" | "hidden";

interface EditForm {
  name: Record<"vi" | "en" | "zh", string>;
  how: Record<"vi" | "en" | "zh", string>;
  target: string;
  rarity: AchievementRarity;
}

const LANGS = [
  { code: "vi", label: "VI" },
  { code: "en", label: "EN" },
  { code: "zh", label: "ZH" },
] as const;

const INPUT =
  "h-10 w-full rounded-xl border border-line bg-cream px-3 text-sm font-semibold text-ink outline-none transition-all placeholder:font-medium placeholder:text-muted/60 focus:border-primary/40 focus:ring-4 focus:ring-primary/10";

function formOf(row: AdminAchievement): EditForm {
  return {
    name: { vi: row.name.vi, en: row.name.en, zh: row.name.zh },
    how: { vi: row.how.vi, en: row.how.en, zh: row.how.zh },
    target: String(row.target),
    rarity: row.rarity,
  };
}

export default function AdminAchievementsPage() {
  const router = useRouter();
  const { t, language } = useSettings();
  const { user, ready: authReady } = useAuth();
  const isAdmin = user?.role === "admin";

  const [rows, setRows] = useState<AdminAchievement[]>([]);
  const [totals, setTotals] = useState({ total: 0, deleted: 0 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [tick, setTick] = useState(0);

  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [group, setGroup] = useState<"all" | AchievementGroup>("all");

  const [viewing, setViewing] = useState<AdminAchievement | null>(null);
  const [preview, setPreview] = useState<{ row: AdminAchievement; mode: "claim" | "view" } | null>(null);
  const [editing, setEditing] = useState<AdminAchievement | null>(null);
  const [form, setForm] = useState<EditForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<AdminAchievement | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [restoring, setRestoring] = useState("");
  const [formError, setFormError] = useState("");

  useEffect(() => {
    if (!authReady || !isAdmin) return;
    let alive = true;
    // The list mirrors the reload button; the flag flips as soon as it is hit.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setError("");
    fetchAdminAchievements()
      .then((reply) => {
        if (!alive) return;
        setRows(Array.isArray(reply.achievements) ? reply.achievements : []);
        setTotals({ total: reply.total ?? 0, deleted: reply.deleted ?? 0 });
      })
      .catch(() => {
        if (alive) setError(t("adminAch.loadFailed"));
      })
      .finally(() => {
        if (alive) {
          setLoading(false);
          setRefreshing(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [authReady, isAdmin, t, tick]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const filterOptions = useMemo(
    () => [
      { value: "all" as Filter, label: t("adminAch.filter.all") },
      { value: "edited" as Filter, label: t("adminAch.filter.edited") },
      { value: "hidden" as Filter, label: t("adminAch.filter.hidden") },
    ],
    [t]
  );

  const groupOptions = useMemo(
    () => [
      { value: "all", label: t("adminAch.group.all") },
      ...GROUP_ORDER.map((value) => ({ value, label: t(GROUP_LABEL[value]) })),
    ],
    [t]
  );

  const rarityOptions = useMemo(
    () => [
      { value: "common", label: t("achievements.rarity.common") },
      { value: "rare", label: t("achievements.rarity.rare") },
      { value: "epic", label: t("achievements.rarity.epic") },
      { value: "legendary", label: t("achievements.rarity.legendary") },
    ],
    [t]
  );

  const visible = useMemo(() => {
    const term = q.trim().toLowerCase();
    return rows.filter((row) => {
      if (filter === "edited" && !row.edited) return false;
      if (filter === "hidden" && !row.deleted) return false;
      if (group !== "all" && row.group !== group) return false;
      if (!term) return true;
      return [row.id, row.name.vi, row.name.en, row.name.zh, row.how.vi, row.how.en, row.how.zh]
        .join(" ")
        .toLowerCase()
        .includes(term);
    });
  }, [rows, q, filter, group]);

  const openEdit = (row: AdminAchievement) => {
    setViewing(null);
    setEditing(row);
    setForm(formOf(row));
    setFormError("");
  };

  const save = async () => {
    if (!editing || !form) return;
    if (!form.name.vi.trim() || !form.name.en.trim() || !form.name.zh.trim()) {
      setFormError(t("adminAch.needName"));
      return;
    }

    setSaving(true);
    setFormError("");
    try {
      const updated = await updateAdminAchievement(editing.id, {
        name: form.name,
        how: form.how,
        rarity: editing.mythic ? undefined : form.rarity,
        target: editing.mythic ? undefined : Number(form.target),
      });
      setRows((current) => current.map((row) => (row.id === updated.id ? updated : row)));
      setEditing(null);
      setForm(null);
      setNotice(t("adminAch.saved"));
    } catch {
      setFormError(t("adminAch.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      const updated = await updateAdminAchievement(pendingDelete.id, { deleted: true });
      setRows((current) => current.map((row) => (row.id === updated.id ? updated : row)));
      setTotals((current) => ({ total: Math.max(0, current.total - 1), deleted: current.deleted + 1 }));
      setPendingDelete(null);
      setViewing(null);
      setNotice(t("adminAch.deleted"));
    } catch {
      setError(t("adminAch.deleteFailed"));
    } finally {
      setDeleting(false);
    }
  };

  const restore = async (row: AdminAchievement) => {
    setRestoring(row.id);
    try {
      const updated = await restoreAdminAchievement(row.id);
      setRows((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      setTotals((current) => ({ total: current.total + 1, deleted: Math.max(0, current.deleted - 1) }));
      setNotice(t("adminAch.restored"));
    } catch {
      setError(t("adminAch.restoreFailed"));
    } finally {
      setRestoring("");
    }
  };

  // The words manager is the admin landing page; a signed-in non-admin is sent
  // back there so the two screens answer the role question the same way.
  if (authReady && !isAdmin) {
    return (
      <Card className="mx-auto max-w-lg p-8 text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-coral-soft text-[#d95736]">
          <ShieldCheck size={26} />
        </span>
        <h1 className="mt-4 font-display text-xl font-extrabold text-ink">{t("admin.notAdminTitle")}</h1>
        <p className="mt-2 text-sm font-medium text-muted">{t("admin.notAdminDesc")}</p>
        <Button className="mt-5" onClick={() => router.replace("/")}>
          {t("admin.backHome")}
        </Button>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="primary">
              <ShieldCheck size={12} /> {t("nav.admin")}
            </Badge>
            <Badge tone="mint">{t("adminAch.count", { count: totals.total })}</Badge>
            {totals.deleted > 0 && <Badge tone="coral">{t("adminAch.hiddenCount", { count: totals.deleted })}</Badge>}
          </div>
          <h1 className="mt-3 font-display text-3xl font-extrabold text-ink sm:text-4xl">
            {t("adminAch.title")}
          </h1>
          <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-muted">
            {t("adminAch.subtitle")}
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => {
            setRefreshing(true);
            setTick((value) => value + 1);
          }}
          disabled={loading || refreshing}
        >
          {loading || refreshing ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
          {t("adminAch.refresh")}
        </Button>
      </header>

      <Card className="relative z-20 space-y-3 p-3.5 sm:p-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
            <input
              value={q}
              onChange={(event) => setQ(event.target.value)}
              placeholder={t("adminAch.search")}
              className="h-11 w-full rounded-2xl border border-line bg-cream pl-10 pr-3 text-sm font-semibold text-ink outline-none transition-all placeholder:font-medium placeholder:text-muted/60 focus:border-primary/40 focus:ring-4 focus:ring-primary/10"
            />
          </div>
          <Select
            value={group}
            options={groupOptions}
            onChange={(value) => setGroup(value as "all" | AchievementGroup)}
            ariaLabel={t("adminAch.group")}
            size="sm"
            className="min-w-36"
          />
        </div>
        <div className="-mx-1 overflow-x-auto px-1 no-scrollbar">
          <Segmented
            options={filterOptions}
            value={filter}
            onChange={setFilter}
            className="whitespace-nowrap"
          />
        </div>
      </Card>

      {notice && <div className="rounded-2xl bg-mint-soft px-4 py-3 text-sm font-bold text-[#178f86]">{notice}</div>}
      {error && <div className="rounded-2xl bg-coral-soft px-4 py-3 text-sm font-bold text-[#b4442a]">{error}</div>}

      {loading ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="achv-card space-y-3 p-4">
              <div className="flex items-center gap-3">
                <Skeleton className="h-14 w-14 rounded-2xl bg-[#1b2340]" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-3 w-2/3 bg-[#1b2340]" />
                  <Skeleton className="h-2.5 w-1/3 bg-[#1b2340]" />
                </div>
              </div>
              <Skeleton className="h-2.5 w-full bg-[#1b2340]" />
            </div>
          ))}
        </div>
      ) : visible.length === 0 ? (
        <EmptyState emoji="🏆" title={t("adminAch.empty")} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((row) => (
            <article
              key={row.id}
              className={cn("achv-card flex h-full flex-col gap-2.5 p-4", row.deleted && "opacity-70")}
              style={rarityVars(row.rarity)}
            >
              <div className="flex items-start gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={badgeArt(row.group, row.slug, true)}
                  alt=""
                  loading="lazy"
                  className={cn("h-14 w-14 shrink-0 object-contain", row.deleted && "grayscale")}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--c1)]">
                    {t(rarityLabelKey(row.rarity))}
                  </p>
                  <h2 className="mt-0.5 truncate text-base font-bold leading-snug text-[#f3f5fb]">
                    {row.name[language]}
                  </h2>
                  <p className="truncate text-3xs font-semibold text-[#6b7699]">{row.id}</p>
                </div>
              </div>

              <p className="line-clamp-2 text-xs leading-relaxed text-[#9aa4bd]">{row.how[language]}</p>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-3xs font-extrabold text-[#d7d9e2]">
                  {t(GROUP_LABEL[row.group])}
                </span>
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-3xs font-extrabold text-[#d7d9e2]">
                  {row.target} {t(unitLabelKey(row.unit))}
                </span>
                {row.edited && (
                  <span className="rounded-full bg-[#f4ce7a]/15 px-2 py-0.5 text-3xs font-extrabold text-[#f4ce7a]">
                    {t("adminAch.edited")}
                  </span>
                )}
                {row.deleted && (
                  <span className="rounded-full bg-coral/20 px-2 py-0.5 text-3xs font-extrabold text-[#ffb3a0]">
                    {t("adminAch.hidden")}
                  </span>
                )}
              </div>

              <div className="mt-auto flex gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => setViewing(row)}
                  title={t("adminAch.view")}
                  className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-white/10 text-2xs font-extrabold text-[#f3f5fb] transition-colors hover:bg-white/15"
                >
                  <Eye size={14} /> {t("adminAch.view")}
                </button>
                <button
                  type="button"
                  onClick={() => openEdit(row)}
                  title={t("adminAch.edit")}
                  className="grid h-9 w-9 place-items-center rounded-xl bg-white/10 text-[#f3f5fb] transition-colors hover:bg-white/15"
                >
                  <Pencil size={14} />
                </button>
                {row.deleted ? (
                  <button
                    type="button"
                    onClick={() => void restore(row)}
                    disabled={restoring === row.id}
                    title={t("adminAch.restore")}
                    className="grid h-9 w-9 place-items-center rounded-xl bg-[#f4ce7a]/15 text-[#f4ce7a] transition-colors hover:bg-[#f4ce7a]/25 disabled:opacity-60"
                  >
                    {restoring === row.id ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setPendingDelete(row)}
                    title={t("adminAch.delete")}
                    className="grid h-9 w-9 place-items-center rounded-xl bg-coral-soft text-[#d95736] transition-colors hover:bg-[#ffd3c9]"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* View: all three languages, so the manager can check a translation. */}
      <Modal open={Boolean(viewing)} onClose={() => setViewing(null)} title={t("adminAch.viewTitle")} wide>
        {viewing && (
          <div className="space-y-4">
            <div className="achv-gallery flex flex-col items-center gap-3 rounded-2xl p-5 text-center" style={rarityVars(viewing.rarity)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={badgeArt(viewing.group, viewing.slug, !viewing.deleted)}
                alt=""
                className={cn("h-28 w-28 object-contain", viewing.deleted && "grayscale")}
              />
              <div>
                <p className="text-2xs font-extrabold uppercase tracking-[0.14em] text-[var(--c1)]">
                  {t(rarityLabelKey(viewing.rarity))} · {t(GROUP_LABEL[viewing.group])}
                </p>
                <h3 className="mt-1 font-display text-xl font-extrabold text-ink">{viewing.name[language]}</h3>
                <p className="mt-1 text-xs font-semibold text-muted">
                  {viewing.target} {t(unitLabelKey(viewing.unit))}
                </p>
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-3">
              {LANGS.map((lang) => (
                <div key={lang.code} className="rounded-2xl border border-line bg-cream p-3">
                  <p className="text-3xs font-extrabold uppercase tracking-[0.12em] text-muted">{lang.label}</p>
                  <p className="mt-1 text-sm font-extrabold text-ink">{viewing.name[lang.code]}</p>
                  <p className="mt-1 text-xs font-medium leading-relaxed text-muted">{viewing.how[lang.code]}</p>
                </div>
              ))}
            </div>

            <div className="rounded-2xl border border-line bg-cream p-3">
              <p className="text-2xs font-extrabold uppercase tracking-[0.12em] text-muted">
                {t("adminAch.previewTitle")}
              </p>
              <p className="mt-1 text-xs font-medium leading-relaxed text-muted">
                {t("adminAch.previewDesc")}
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPreview({ row: viewing, mode: "view" })}
                >
                  <Eye size={14} /> {t("adminAch.previewView")}
                </Button>
                <Button size="sm" onClick={() => setPreview({ row: viewing, mode: "claim" })}>
                  <Award size={14} /> {t("adminAch.previewClaim")}
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button onClick={() => openEdit(viewing)}>
                <Pencil size={15} /> {t("adminAch.edit")}
              </Button>
              {viewing.deleted ? (
                <Button variant="outline" onClick={() => void restore(viewing)} disabled={restoring === viewing.id}>
                  <RotateCcw size={15} /> {t("adminAch.restore")}
                </Button>
              ) : (
                <Button variant="danger" onClick={() => setPendingDelete(viewing)}>
                  <Trash2 size={15} /> {t("adminAch.delete")}
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Edit: text in every language, plus target/rarity for goal plates. */}
      <Modal open={Boolean(editing)} onClose={() => setEditing(null)} title={t("adminAch.editTitle")} wide>
        {editing && form && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-2xs font-bold text-muted">
              <span className="rounded-full bg-cream px-2.5 py-1 font-mono">{editing.id}</span>
              <span>{t(GROUP_LABEL[editing.group])}</span>
              {editing.mythic && <span className="text-[#a67800]">{t("adminAch.mythic")}</span>}
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              {LANGS.map((lang) => (
                <div key={lang.code} className="space-y-2">
                  <p className="text-2xs font-extrabold uppercase tracking-[0.12em] text-muted">{lang.label}</p>
                  <label className="block">
                    <span className="sr-only">{t("adminAch.name")}</span>
                    <input
                      value={form.name[lang.code]}
                      onChange={(event) =>
                        setForm((current) =>
                          current
                            ? { ...current, name: { ...current.name, [lang.code]: event.target.value } }
                            : current
                        )
                      }
                      placeholder={t("adminAch.name")}
                      className={INPUT}
                    />
                  </label>
                  <label className="block">
                    <span className="sr-only">{t("adminAch.how")}</span>
                    <textarea
                      value={form.how[lang.code]}
                      onChange={(event) =>
                        setForm((current) =>
                          current
                            ? { ...current, how: { ...current.how, [lang.code]: event.target.value } }
                            : current
                        )
                      }
                      placeholder={t("adminAch.how")}
                      rows={3}
                      className="w-full rounded-xl border border-line bg-cream px-3 py-2 text-sm font-medium text-ink outline-none transition-all placeholder:text-muted/60 focus:border-primary/40 focus:ring-4 focus:ring-primary/10"
                    />
                  </label>
                </div>
              ))}
            </div>

            {!editing.mythic && (
              <div className="grid grid-cols-2 gap-2 sm:max-w-md">
                <label className="block">
                  <span className="mb-1 block text-2xs font-extrabold uppercase tracking-[0.12em] text-muted">
                    {t("adminAch.target")}
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={100000}
                    value={form.target}
                    onChange={(event) =>
                      setForm((current) => (current ? { ...current, target: event.target.value } : current))
                    }
                    className={INPUT}
                  />
                </label>
                <div>
                  <span className="mb-1 block text-2xs font-extrabold uppercase tracking-[0.12em] text-muted">
                    {t("adminAch.rarity")}
                  </span>
                  <Select
                    value={form.rarity}
                    options={rarityOptions}
                    onChange={(value) =>
                      setForm((current) =>
                        current ? { ...current, rarity: value as AchievementRarity } : current
                      )
                    }
                    ariaLabel={t("adminAch.rarity")}
                  />
                </div>
              </div>
            )}

            {formError && <p className="text-sm font-bold text-[#d95736]">{formError}</p>}

            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void save()} disabled={saving}>
                {saving && <Loader2 size={15} className="animate-spin" />}
                {t("adminAch.save")}
              </Button>
              <Button variant="outline" onClick={() => setEditing(null)} disabled={saving}>
                {t("common.cancel")}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Delete: soft, so the claims stay and the plate can come back. */}
      <Modal
        open={Boolean(pendingDelete)}
        onClose={() => setPendingDelete(null)}
        title={t("adminAch.deleteTitle")}
      >
        {pendingDelete && (
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-2xl bg-coral-soft p-3">
              <Award size={22} className="shrink-0 text-[#d95736]" />
              <div className="min-w-0">
                <p className="truncate text-sm font-extrabold text-ink">{pendingDelete.name[language]}</p>
                <p className="text-2xs font-semibold text-muted">{pendingDelete.id}</p>
              </div>
            </div>
            <p className="text-sm font-medium leading-relaxed text-muted">
              {t("adminAch.deleteDesc", { name: pendingDelete.name[language] })}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="danger" onClick={() => void confirmDelete()} disabled={deleting}>
                {deleting && <Loader2 size={15} className="animate-spin" />}
                {t("adminAch.delete")}
              </Button>
              <Button variant="outline" onClick={() => setPendingDelete(null)} disabled={deleting}>
                {t("common.cancel")}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Admin test: the same full-screen claim/view screen the learner sees. */}
      {preview && (
        <AchievementCelebrationOverlay
          def={preview.row}
          mode={preview.mode}
          goalTarget={preview.row.target}
          claimedAt={preview.mode === "view" ? new Date().toISOString() : ""}
          onClose={() => setPreview(null)}
        />
      )}
    </div>
  );
}
