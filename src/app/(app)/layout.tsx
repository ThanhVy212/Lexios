import type { ReactNode } from "react";
import { AchievementsProvider } from "@/components/achievements";
import AppShell from "@/components/AppShell";

/**
 * Every in-app screen shares the navbar/sidebar chrome. Auth screens live in
 * the `(auth)` group instead, so the shell is never rendered — and never has
 * to guess from the pathname whether it should be there.
 *
 * The achievement collection sits here, with the shell and inside the account
 * providers: every screen of the app can then read it and report progress.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <AchievementsProvider>
      <AppShell>{children}</AppShell>
    </AchievementsProvider>
  );
}
