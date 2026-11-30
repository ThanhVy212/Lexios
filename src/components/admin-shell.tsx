"use client";

import Link from "next/link";
import { notFound, usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { ArrowLeft, Award, BarChart3, Flag, LibraryBig, LogOut, ShieldCheck } from "lucide-react";
import Logo from "@/components/Logo";
import { useAuth, useSettings } from "@/components/providers";
import { cn } from "@/lib/utils";

const ADMIN_NAV = [
  { href: "/admin", key: "admin.tabs.words", icon: LibraryBig },
  { href: "/admin/analytics", key: "admin.tabs.analytics", icon: BarChart3 },
  { href: "/admin/achievements", key: "admin.tabs.achievements", icon: Award },
  { href: "/admin/reports", key: "admin.tabs.reports", icon: Flag },
];

/**
 * The admin console has its own chrome: no learner topbar, no bottom tab bar,
 * no achievement overlays. It shares only the root providers (session, settings,
 * language), so an administrator can move between management screens without
 * the app shell around them.
 */
export default function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { t } = useSettings();
  const { user, ready, signOut } = useAuth();

  if (ready && (!user || user.role !== "admin")) {
    notFound();
  }

  const isActive = (href: string) =>
    href === "/admin" ? pathname === "/admin" : pathname.startsWith(href);

  const navItems = ready && user?.role === "admin" ? ADMIN_NAV : [];

  const navLink = (href: string, key: string, Icon: typeof LibraryBig, compact = false) => {
    const active = isActive(href);
    return (
      <Link
        key={href}
        href={href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex items-center gap-2.5 rounded-2xl font-bold transition-colors",
          compact ? "shrink-0 px-3 py-2 text-2xs" : "px-3 py-2.5 text-sm",
          active
            ? "bg-primary text-white shadow-[0_10px_24px_-14px_rgba(108,76,241,0.9)]"
            : "text-muted hover:bg-[#f2ede4] hover:text-ink"
        )}
      >
        <span
          className={cn(
            "flex shrink-0 items-center justify-center rounded-xl",
            compact ? "h-7 w-7" : "h-8 w-8",
            active ? "bg-white/15" : "bg-[#f4efe7]"
          )}
        >
          <Icon size={compact ? 14 : 16} />
        </span>
        <span className="truncate">{t(key)}</span>
      </Link>
    );
  };

  return (
    <div className="min-h-screen bg-cream">
      <header className="fixed inset-x-0 top-0 z-50 h-16 border-b border-line/80 bg-paper/90 backdrop-blur-xl">
        <div className="flex h-full items-center gap-2.5 px-3 sm:px-5">
          <Logo href="/admin" compact markSize={32} />
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-sm font-extrabold leading-tight text-ink">
              <ShieldCheck size={14} className="text-primary" />
              {t("admin.console")}
            </p>
            <p className="hidden truncate text-2xs font-semibold text-muted sm:block">
              {t("admin.consoleSubtitle")}
            </p>
          </div>

          <div className="ml-auto flex items-center gap-1.5">
            {ready && user && (
              <span className="hidden max-w-[14rem] truncate rounded-xl bg-[#f4efe7] px-3 py-2 text-2xs font-bold text-muted sm:block">
                {user.email}
              </span>
            )}
            <Link
              href="/"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line bg-paper px-2.5 text-2xs font-extrabold text-ink transition-colors hover:border-primary/40 hover:bg-primary-soft/50"
            >
              <ArrowLeft size={14} />
              <span className="hidden sm:inline">{t("admin.backToApp")}</span>
            </Link>
            {ready && user && (
              <button
                type="button"
                onClick={() => void signOut()}
                aria-label={t("account.signOut")}
                title={t("account.signOut")}
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-paper text-[#b4442a] transition-colors hover:bg-coral-soft"
              >
                <LogOut size={15} />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Desktop rail */}
      <aside className="fixed bottom-0 left-0 top-16 z-40 hidden w-60 flex-col border-r border-line/80 bg-paper/80 px-3 py-4 backdrop-blur-xl lg:flex">
        <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto no-scrollbar" aria-label={t("nav.admin")}>
          {navItems.map(({ href, key, icon: Icon }) => navLink(href, key, Icon))}
        </nav>
        <Link
          href="/"
          className="mt-3 flex items-center gap-2 rounded-2xl border border-line bg-paper px-3 py-2.5 text-2xs font-extrabold text-muted transition-colors hover:text-ink"
        >
          <ArrowLeft size={14} /> {t("admin.backToApp")}
        </Link>
      </aside>

      <main className="pt-16 lg:pl-60">
        <div className="mx-auto w-full max-w-[100rem] px-3 pb-14 pt-4 sm:px-6 sm:pb-16">
          {navItems.length > 0 && (
            <nav
              className="-mx-1 mb-3 flex gap-1.5 overflow-x-auto px-1 pb-1 no-scrollbar lg:hidden"
              aria-label={t("nav.admin")}
            >
              {navItems.map(({ href, key, icon: Icon }) => navLink(href, key, Icon, true))}
            </nav>
          )}
          {children}
        </div>
      </main>
    </div>
  );
}
