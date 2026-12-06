"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  BarChart3,
  BookOpenText,
  ChevronRight,
  ChevronsLeft,
  Folder,
  Gamepad2,
  Home,
  Languages,
  LibraryBig,
  Loader2,
  LogIn,
  LogOut,
  Menu,
  PlusCircle,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Trophy,
  X,
} from "lucide-react";
import { AchievementCelebration, AchievementToaster } from "@/components/achievements";
import Logo from "@/components/Logo";
import { OfflineBanner } from "@/components/offline";
import StreakBadge from "@/components/StreakBadge";
import { AvatarContent } from "@/components/ui";
import { useAuth, useProgress, useSettings } from "@/components/providers";
import { LANGUAGE_LABELS, LANGUAGE_SHORT } from "@/lib/i18n";
import { streakBadgeIcon, streakIconMotion } from "@/lib/streak";
import { cn } from "@/lib/utils";
import { playSfx } from "@/lib/audio";

const NAV: Array<{
  href: string;
  key: string;
  icon: typeof Home;
  /** Only rendered for administrators. */
  adminOnly?: boolean;
}> = [
  { href: "/", key: "nav.home", icon: Home },
  { href: "/learn", key: "nav.learn", icon: BookOpenText },
  { href: "/review", key: "nav.review", icon: RotateCcw },
  { href: "/games", key: "nav.games", icon: Gamepad2 },
  { href: "/vocabulary", key: "nav.dictionary", icon: LibraryBig },
  { href: "/decks", key: "nav.decks", icon: Folder },
  { href: "/progress", key: "nav.progress", icon: BarChart3 },
  { href: "/achievements", key: "nav.achievements", icon: Trophy },
  { href: "/add", key: "nav.add", icon: PlusCircle },
  { href: "/settings", key: "nav.settings", icon: Settings },
  { href: "/admin", key: "nav.admin", icon: ShieldCheck, adminOnly: true },
];

const MOBILE_NAV = ["/", "/learn", "/review", "/vocabulary", "/settings"];

const SIDEBAR_KEY = "lexio.sidebar.v1";

const LANGUAGES = ["vi", "en", "zh"] as const;

export default function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { t, settings, updateSettings } = useSettings();
  const { streak } = useProgress();
  const { user, ready, signOut } = useAuth();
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

  useEffect(() => {
    if (typeof window === "undefined") return;
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;

    if (isStandalone && !sessionStorage.getItem("lexio_app_boot_sound")) {
      sessionStorage.setItem("lexio_app_boot_sound", "1");
      playSfx("mobile-loading-app");
    }
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }
  }, [pathname]);

  const handleMenuChange = (open: boolean) => {
    playSfx("mobile-menu-popon-off");
    setMenuOpen(open);
  };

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
  // The plates carry the count themselves; screen readers get one sentence.
  const streakLabel = `${streak} ${t("common.days")}`;
  // Avatar fallback: two initials from the display name (or the email).
  const initials = user
    ? (user.name || user.email)
        .split(/[\s@._-]+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() ?? "")
        .join("")
    : "";

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    if (!search.trim()) return;
    router.push(`/vocabulary?q=${encodeURIComponent(search.trim())}`);
    handleMenuChange(false);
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

  // Sign-in screens live outside this layout's route group, so the shell
  // never renders for them and the server/client trees always agree.
  return (
    <div className="min-h-screen">
      {/* Fixed top navigation bar */}
      <header className="app-topbar fixed inset-x-0 top-0 z-50 h-20 border-b border-line/70 bg-paper/85 backdrop-blur-xl">
        <div className="flex h-full items-center gap-2 px-3 sm:gap-3 sm:px-4">
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={collapsed ? t("nav.expand") : t("nav.collapse")}
            title={collapsed ? t("nav.expand") : t("nav.collapse")}
            className="hidden h-11 w-11 items-center justify-center rounded-2xl border border-line bg-paper text-muted transition-colors hover:text-ink lg:flex"
          >
            <ChevronsLeft size={18} className={cn("transition-transform duration-300", collapsed && "rotate-180")} />
          </button>

          {/* Logo renders its own anchor to the home page, so it must not be
              wrapped in another link. */}
          <div className="shrink-0">
            <span className="sm:hidden">
              <Logo compact href="/" />
            </span>
            <span className="hidden sm:block">
              <Logo href="/" />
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
              className="h-11 w-full rounded-full border border-line bg-cream pl-10 pr-12 text-sm font-medium text-ink outline-none transition-all placeholder:text-muted/60 focus:border-primary/40 focus:bg-paper focus:ring-4 focus:ring-primary/10"
            />
            <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-md border border-line bg-paper px-1.5 py-0.5 text-2xs font-bold text-muted sm:block">
              /
            </kbd>
          </form>

          <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
            {/* The plate is the whole pill: flame, rim and the live count. */}
            <StreakBadge streak={streak} size="small" label={streakLabel} className="w-[5.5rem] shrink-0 sm:w-[6.5rem]" />
            <div className="hidden sm:block">{languageSwitch}</div>
            <button
              type="button"
              onClick={() => handleMenuChange(true)}
              aria-label={t("shell.menu")}
              className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#f3efe8] text-ink lg:hidden"
            >
              <Menu size={19} />
            </button>
          </div>
        </div>
      </header>

      {/* Collapsible desktop sidebar */}
      <aside
        className={cn(
          "fixed bottom-0 left-0 top-20 z-40 hidden flex-col border-r border-line/80 bg-paper/80 px-3 py-4 backdrop-blur-xl transition-[width] duration-300 lg:flex",
          collapsed ? "w-[5.25rem]" : "w-[16.5rem]"
        )}
      >
        {/* `min-h-0` lets the nav scroll on short screens instead of pushing the
            streak card and the sign-in button out of the bottom. */}
        <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto no-scrollbar">
          {NAV.filter((item) => !item.adminOnly || user?.role === "admin").map(({ href, key, icon: Icon }) => {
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
          // Collapsed, the wide plate has no room to be readable: the square
          // glyph plus the count stands in, exactly like the progress tile.
          <div className="mt-3 flex shrink-0 flex-col items-center gap-1.5 rounded-2xl bg-[#f4efe7] py-2.5" title={streakLabel}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={streakBadgeIcon(streak)}
              alt=""
              aria-hidden="true"
              className={cn("h-8 w-8 rounded-xl object-cover", streakIconMotion(streak))}
            />
            <span className="text-sm font-extrabold text-ink tabular-nums">{streak}</span>
          </div>
        ) : (
          <StreakBadge streak={streak} size="full" label={streakLabel} className="mt-3 w-full shrink-0" />
        )}

        {/* Reserve the account slot while the session probe runs, so the
            sidebar does not jump when the sign-in button (or profile) appears. */}
        {!ready &&
          (collapsed ? (
            <div
              role="status"
              aria-label={t("common.loading")}
              className="mx-auto mt-2.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#ece6dc]"
            >
              <Loader2 size={18} className="animate-spin text-muted" />
            </div>
          ) : (
            <div
              role="status"
              aria-label={t("common.loading")}
              className="mt-2.5 flex shrink-0 items-center gap-2.5 rounded-2xl bg-[#f4efe7] px-3 py-2.5"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#e6dfd2]">
                <Loader2 size={17} className="animate-spin text-muted" />
              </span>
              <span className="min-w-0 flex-1 space-y-1.5">
                <span className="block h-2.5 w-24 animate-pulse rounded-full bg-[#e0d8ca]" />
                <span className="block h-2 w-16 animate-pulse rounded-full bg-[#e8e1d5]" />
              </span>
            </div>
          ))}

        {/* Sign-in sits under the streak card now: the app stays readable as a
            guest, but anything tied to progress starts here. */}
        {ready &&
          !user &&
          (collapsed ? (
            <Link
              href="/signin"
              title={t("auth.signIn")}
              aria-label={t("auth.signIn")}
              className="mx-auto mt-2.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary text-white shadow-[0_10px_24px_-14px_rgba(108,76,241,0.95)] transition-colors hover:bg-primary-deep"
            >
              <LogIn size={18} />
            </Link>
          ) : (
            <Link
              href="/signin"
              className="mt-2.5 flex shrink-0 items-center gap-2.5 rounded-2xl bg-primary px-3 py-2.5 text-white shadow-[0_10px_24px_-14px_rgba(108,76,241,0.95)] transition-colors hover:bg-primary-deep"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15">
                <LogIn size={17} />
              </span>
              <span className="min-w-0 flex-1 truncate text-sm font-extrabold">{t("auth.signIn")}</span>
              <ChevronRight size={15} className="shrink-0 opacity-70" />
            </Link>
          ))}

        {/* The signed-in profile belongs with the streak and the sign-in prompt,
            not the top bar: same column, same "your account" context. */}
        {ready &&
          user &&
          (collapsed ? (
            <div className="mt-2.5 flex shrink-0 flex-col items-center gap-1">
              <Link
                href="/settings"
                title={user.name}
                aria-label={t("account.manage")}
                className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-2xl border border-line bg-primary-soft text-xs font-extrabold text-primary transition-colors hover:border-primary/40"
              >
                <AvatarContent src={user.avatar} fallback={initials} />
              </Link>
              <button
                type="button"
                onClick={() => void signOut()}
                title={t("account.signOut")}
                aria-label={t("account.signOut")}
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-paper text-[#b4442a] transition-colors hover:bg-coral-soft"
              >
                <LogOut size={16} />
              </button>
            </div>
          ) : (
            <div className="mt-2 shrink-0 rounded-2xl bg-[#f4efe7] p-2.5">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-primary-soft text-xs font-extrabold text-primary">
                  <AvatarContent src={user.avatar} fallback={initials} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-extrabold text-ink">{user.name}</p>
                  <p className="truncate text-2xs font-semibold text-muted">{user.email}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  title={t("account.signOut")}
                  aria-label={t("account.signOut")}
                  className="shrink-0 rounded-xl bg-paper p-2 text-[#b4442a] transition-colors hover:bg-coral-soft"
                >
                  <LogOut size={15} />
                </button>
              </div>
            </div>
          ))}
      </aside>

      {/* Mobile drawer */}
      {menuOpen && (
        <div className="fixed inset-0 z-50 bg-[#1d1530]/45 backdrop-blur-sm lg:hidden" onClick={() => handleMenuChange(false)}>
          <div
            className="animate-pop absolute inset-x-3 top-3 rounded-[28px] bg-paper p-5 shadow-soft"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              {/* The drawer owns this logo, so following it home also closes
                  the overlay instead of leaving it on top of the new page. */}
              <div onClick={() => handleMenuChange(false)}>
                <Logo href="/" />
              </div>
              <button
                type="button"
                onClick={() => handleMenuChange(false)}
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
              {NAV.filter((item) => !item.adminOnly || user?.role === "admin").map(({ href, key, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  onClick={() => handleMenuChange(false)}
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

            {user && (
              <div className="mt-4 flex items-center gap-2.5 rounded-2xl bg-[#f4efe7] p-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-primary-soft text-xs font-extrabold text-primary">
                  <AvatarContent src={user.avatar} fallback={initials} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-extrabold text-ink">{user.name}</p>
                  <p className="truncate text-2xs font-semibold text-muted">{user.email}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  aria-label={t("account.signOut")}
                  className="rounded-xl bg-paper p-2 text-[#b4442a] transition-colors hover:bg-coral-soft"
                >
                  <LogOut size={16} />
                </button>
              </div>
            )}

            {!ready && (
              <div
                role="status"
                aria-label={t("common.loading")}
                className="mt-4 flex items-center gap-2.5 rounded-2xl bg-[#f4efe7] p-3"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#e6dfd2]">
                  <Loader2 size={18} className="animate-spin text-muted" />
                </span>
                <span className="min-w-0 flex-1 space-y-1.5">
                  <span className="block h-3 w-28 animate-pulse rounded-full bg-[#e0d8ca]" />
                  <span className="block h-2.5 w-36 animate-pulse rounded-full bg-[#e8e1d5]" />
                </span>
              </div>
            )}

            {ready && !user && (
              <Link
                href="/signin"
                onClick={() => handleMenuChange(false)}
                className="mt-4 flex items-center gap-2.5 rounded-2xl bg-primary p-3 text-white"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15">
                  <LogIn size={18} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-extrabold">{t("auth.signIn")}</span>
                  <span className="block text-2xs font-semibold text-white/75">
                    {t("account.guestShort")}
                  </span>
                </span>
              </Link>
            )}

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
          "app-main pt-20 transition-[padding] duration-300",
          collapsed ? "lg:pl-[5.25rem]" : "lg:pl-[16.5rem]"
        )}
      >
        {/* The cap is generous enough that wide monitors get content, not two
            very wide empty gutters. */}
        <div className="app-main-inner mx-auto min-h-[calc(100vh-5rem)] w-full max-w-[140rem] px-4 pb-32 pt-6 sm:px-6 lg:px-3 lg:pb-12">
          {children}
        </div>
      </main>

      {/* Mobile bottom nav */}
      <nav className="app-bottom-nav fixed inset-x-0 bottom-0 z-40 border-t border-line/80 bg-paper/90 px-2 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden">
        <div className="mx-auto flex max-w-md items-center justify-around py-2">
          {NAV.filter((item) => MOBILE_NAV.includes(item.href)).map(({ href, key, icon: Icon }) => {
            const active = isActive(href);
            return (
              <Link
                key={href}
                href={href}
                onClick={() => {
                  if (typeof window !== "undefined") {
                    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
                  }
                }}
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

      {/* Collection overlays: the "goal reached" toast and the claim reward.
          Both are mounted once, so any screen can raise them. */}
      <AchievementToaster />
      <AchievementCelebration />
      <OfflineBanner />
    </div>
  );
}
