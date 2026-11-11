"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  BarChart3,
  BookOpenText,
  ChevronRight,
  ChevronsLeft,
  Compass,
  Gamepad2,
  Home,
  Languages,
  LibraryBig,
  Menu,
  PlusCircle,
  RotateCcw,
  Search,
  Settings,
  X,
} from "lucide-react";
import Logo from "@/components/Logo";
import { useProgress, useSettings } from "@/components/providers";
import { LANGUAGE_LABELS, LANGUAGE_SHORT } from "@/lib/i18n";
import { streakBadge, streakBadgeIcon, streakIconMotion, streakBadgeTone } from "@/lib/streak";
import { cn, percent } from "@/lib/utils";

const NAV = [
  { href: "/", key: "nav.home", icon: Home },
  { href: "/learn", key: "nav.learn", icon: BookOpenText },
  { href: "/review", key: "nav.review", icon: RotateCcw },
  { href: "/topics", key: "nav.topics", icon: Compass },
  { href: "/games", key: "nav.games", icon: Gamepad2 },
  { href: "/vocabulary", key: "nav.dictionary", icon: LibraryBig },
  { href: "/progress", key: "nav.progress", icon: BarChart3 },
  { href: "/add", key: "nav.add", icon: PlusCircle },
  { href: "/settings", key: "nav.settings", icon: Settings },
];

const MOBILE_NAV = ["/", "/learn", "/review", "/topics", "/vocabulary"];

const SIDEBAR_KEY = "lexio.sidebar.v1";

const LANGUAGES = ["vi", "en", "zh"] as const;

export default function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { t, settings, updateSettings } = useSettings();
  const { streak, today } = useProgress();
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [search, setSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  // Reading storage inside the state initializer would make the first client
  // render disagree with the server HTML, so the saved layout is restored
  // right after hydration instead.
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (localStorage.getItem(SIDEBAR_KEY) === "1") setCollapsed(true);
    } catch {
      // ignore storage failures
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey) return;
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      event.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const toggleSidebar = () => {
    setCollapsed((current) => {
      const next = !current;
      try {
        localStorage.setItem(SIDEBAR_KEY, next ? "1" : "0");
      } catch {
        // ignore storage failures
      }
      return next;
    });
  };

  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));
  const done = today.newWords + today.reviews;
  // Capped at 100% so the sidebar bar cannot overflow its track.
  const goalPct = Math.min(100, percent(done, settings.dailyGoal));
  // One surface for both badges: the navbar pill and the sidebar card differ
  // only in size, never in colour.
  const badgeTone = streakBadgeTone(streak);

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    if (!search.trim()) return;
    router.push(`/vocabulary?q=${encodeURIComponent(search.trim())}`);
    setMenuOpen(false);
  };

  const languageSwitch = (
    <div className="flex items-center gap-0.5 rounded-full border border-line bg-paper/80 p-0.5">
      <Languages size={13} className="ml-1.5 hidden text-muted/80 sm:block" />
      {LANGUAGES.map((lang) => (
        <button
          key={lang}
          type="button"
          onClick={() => updateSettings({ language: lang })}
          aria-pressed={settings.language === lang}
          aria-label={LANGUAGE_LABELS[lang]}
          title={LANGUAGE_LABELS[lang]}
          className={cn(
            "min-w-8 rounded-full px-2 py-1 text-2xs font-extrabold tracking-[0.04em] transition-all",
            settings.language === lang ? "bg-primary text-white shadow-sm" : "text-muted hover:text-ink"
          )}
        >
          {LANGUAGE_SHORT[lang]}
        </button>
      ))}
    </div>
  );

  return (
    <div className="min-h-screen">
      {/* Fixed top navigation bar */}
      <header className="fixed inset-x-0 top-0 z-50 h-16 border-b border-line/70 bg-paper/85 backdrop-blur-xl">
        <div className="flex h-full items-center gap-2 px-3 sm:gap-3 sm:px-4">
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={collapsed ? t("nav.expand") : t("nav.collapse")}
            title={collapsed ? t("nav.expand") : t("nav.collapse")}
            className="hidden h-10 w-10 items-center justify-center rounded-2xl border border-line bg-paper text-muted transition-colors hover:text-ink lg:flex"
          >
            <ChevronsLeft size={18} className={cn("transition-transform duration-300", collapsed && "rotate-180")} />
          </button>

          {/* Logo renders its own anchor, so it must not be wrapped in another link. */}
          <div className="shrink-0">
            <span className="sm:hidden">
              <Logo compact />
            </span>
            <span className="hidden sm:block">
              <Logo />
            </span>
          </div>

          <form onSubmit={submitSearch} className="relative ml-1 w-full max-w-lg">
            <Search size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
            <input
              ref={searchRef}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t("shell.searchPlaceholder")}
              aria-label={t("nav.search")}
              className="h-10 w-full rounded-full border border-line bg-cream pl-10 pr-12 text-sm font-medium text-ink outline-none transition-all placeholder:text-muted/60 focus:border-primary/40 focus:bg-paper focus:ring-4 focus:ring-primary/10"
            />
            <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-md border border-line bg-paper px-1.5 py-0.5 text-2xs font-bold text-muted sm:block">
              /
            </kbd>
          </form>

          <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
            <div
              className={cn(
                "relative flex items-center gap-1.5 overflow-hidden rounded-full px-2.5 py-1.5 text-xs font-extrabold ring-1 ring-white/10",
                badgeTone.surface,
                badgeTone.text
              )}
              title={t("nav.streak")}
            >
              {/* Compact streak artwork: the fire grows with every milestone. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={streakBadge(streak, "small")}
                alt=""
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-95"
              />
              {/* Soft scrim keeps the number readable on the brightest tiers. */}
              <span className="pointer-events-none absolute inset-0 bg-[#160f2b]/25" aria-hidden="true" />
              {/* Tier glyph replaces the generic flame, so the icon matches the milestone. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={streakBadgeIcon(streak)}
                alt=""
                aria-hidden="true"
                className={cn("relative h-5 w-5 shrink-0 rounded-md object-cover", streakIconMotion(streak))}
              />
              <span className="relative">{streak}</span>
              <span className={cn("relative hidden font-bold sm:inline", badgeTone.caption)}>
                {t("common.days")}
              </span>
            </div>
            <div className="hidden sm:block">{languageSwitch}</div>
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label={t("shell.menu")}
              className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#f3efe8] text-ink lg:hidden"
            >
              <Menu size={19} />
            </button>
          </div>
        </div>
      </header>

      {/* Collapsible desktop sidebar */}
      <aside
        className={cn(
          "fixed bottom-0 left-0 top-16 z-40 hidden flex-col border-r border-line/80 bg-paper/80 px-3 py-5 backdrop-blur-xl transition-[width] duration-300 lg:flex",
          collapsed ? "w-[84px]" : "w-[264px]"
        )}
      >
        <nav className="flex-1 space-y-1 overflow-y-auto no-scrollbar">
          {NAV.map(({ href, key, icon: Icon }) => {
            const active = isActive(href);
            return (
              <Link
                key={href}
                href={href}
                title={collapsed ? t(key) : undefined}
                className={cn(
                  "group flex items-center gap-3 rounded-2xl px-2.5 py-2.5 text-sm font-bold transition-all",
                  collapsed && "justify-center px-0",
                  active
                    ? "bg-primary text-white shadow-[0_10px_24px_-12px_rgba(108,76,241,0.9)]"
                    : "text-muted hover:bg-[#f2ede4] hover:text-ink"
                )}
              >
                <span
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors",
                    active ? "bg-white/15" : "bg-[#f4efe7] text-muted group-hover:bg-white"
                  )}
                >
                  <Icon size={17} />
                </span>
                {!collapsed && <span className="flex-1 truncate">{t(key)}</span>}
                {!collapsed && active && <ChevronRight size={15} className="opacity-70" />}
              </Link>
            );
          })}
        </nav>

        {collapsed ? (
          <div
            className={cn(
              "relative mt-3 flex flex-col items-center gap-1 overflow-hidden rounded-2xl py-3",
              badgeTone.surface,
              badgeTone.text
            )}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={streakBadge(streak, "full")}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover animate-streak-glow"
            />
            <span className="pointer-events-none absolute inset-0 bg-[#160f2b]/30" aria-hidden="true" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={streakBadgeIcon(streak)}
              alt=""
              aria-hidden="true"
              className={cn("relative h-8 w-8 rounded-xl object-cover", streakIconMotion(streak))}
            />
            <span className="relative text-sm font-extrabold">{streak}</span>
          </div>
        ) : (
          <div
            className={cn(
              "relative mt-4 overflow-hidden rounded-[22px] p-4 ring-1 ring-white/10",
              badgeTone.surface,
              badgeTone.text
            )}
          >
            {/* Full-strength streak artwork glows behind the streak card. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={streakBadge(streak, "full")}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover animate-streak-glow"
            />
            <span className="pointer-events-none absolute inset-0 bg-[#160f2b]/35" aria-hidden="true" />
            <div className="relative flex items-center gap-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={streakBadgeIcon(streak)}
                alt=""
                aria-hidden="true"
                className={cn("h-9 w-9 shrink-0 rounded-xl object-cover ring-1 ring-white/15", streakIconMotion(streak))}
              />
              <div>
                <p className={cn("text-2xs font-bold uppercase tracking-[0.16em]", badgeTone.caption)}>{t("common.streak")}</p>
                <p className="font-display text-xl font-extrabold leading-tight">
                  {streak} <span className={cn("text-xs font-bold", badgeTone.caption)}>{t("common.days")}</span>
                </p>
              </div>
            </div>
            <div className="relative mt-3">
              <div className={cn("flex items-center justify-between text-2xs font-bold", badgeTone.caption)}>
                <span>{t("common.today")}</span>
                <span>
                  {done}/{settings.dailyGoal}
                </span>
              </div>
              <div className={cn("mt-1.5 h-2 overflow-hidden rounded-full", badgeTone.track)}>
                <div
                  className={cn("h-full rounded-full transition-all duration-700", badgeTone.fill)}
                  style={{ width: `${goalPct}%` }}
                />
              </div>
            </div>
          </div>
        )}
      </aside>

      {/* Mobile drawer */}
      {menuOpen && (
        <div className="fixed inset-0 z-50 bg-[#1d1530]/45 backdrop-blur-sm lg:hidden" onClick={() => setMenuOpen(false)}>
          <div
            className="animate-pop absolute inset-x-3 top-3 rounded-[28px] bg-paper p-5 shadow-soft"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <Logo />
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                aria-label={t("common.close")}
                className="rounded-xl bg-[#f3efe8] p-2 text-muted"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={submitSearch} className="relative mt-5">
              <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t("shell.searchPlaceholder")}
                className="h-11 w-full rounded-2xl border border-line bg-cream pl-10 pr-3 text-sm font-medium outline-none focus:border-primary/40 focus:ring-4 focus:ring-primary/10"
              />
            </form>

            <div className="mt-4 grid grid-cols-2 gap-2">
              {NAV.map(({ href, key, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setMenuOpen(false)}
                  className={cn(
                    "flex items-center gap-2.5 rounded-2xl px-3 py-3 text-sm font-bold",
                    isActive(href) ? "bg-primary text-white" : "bg-[#f4efe7] text-muted"
                  )}
                >
                  <Icon size={17} />
                  {t(key)}
                </Link>
              ))}
            </div>

            <div className="mt-4 flex items-center justify-between rounded-2xl bg-[#f4efe7] p-3">
              <div className="flex items-center gap-2 text-xs font-bold text-muted">
                <Languages size={16} /> {t("common.language")}
              </div>
              <div className="flex gap-1">
                {LANGUAGES.map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => updateSettings({ language: lang })}
                    className={cn(
                      "rounded-lg px-2.5 py-1.5 text-2xs font-extrabold",
                      settings.language === lang ? "bg-primary text-white" : "bg-paper text-muted"
                    )}
                  >
                    {LANGUAGE_LABELS[lang]}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main content */}
      <main
        className={cn(
          "pt-16 transition-[padding] duration-300",
          collapsed ? "lg:pl-[84px]" : "lg:pl-[264px]"
        )}
      >
        {/* Wide screens get a much wider canvas: the gutters between the
            content and both edges shrank by roughly 75%. */}
        <div className="mx-auto min-h-[calc(100vh-4rem)] w-full max-w-[1560px] px-4 pb-32 pt-6 sm:px-6 lg:px-2 lg:pb-12">
          {children}
        </div>
      </main>

      {/* Mobile bottom nav */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line/80 bg-paper/90 px-2 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden">
        <div className="mx-auto flex max-w-md items-center justify-around py-2">
          {NAV.filter((item) => MOBILE_NAV.includes(item.href)).map(({ href, key, icon: Icon }) => {
            const active = isActive(href);
            return (
              <Link
                key={href}
                href={href}
                className={cn(
                  "flex min-w-14 flex-col items-center gap-1 rounded-2xl px-2 py-1.5 text-2xs font-extrabold transition-all",
                  active ? "text-primary" : "text-muted"
                )}
              >
                <span className={cn("flex h-9 w-9 items-center justify-center rounded-2xl", active ? "bg-primary-soft" : "")}>
                  <Icon size={19} />
                </span>
                {t(key)}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
