import type { ReactNode } from "react";
import AppShell from "@/components/AppShell";

/**
 * Every in-app screen shares the navbar/sidebar chrome. Auth screens live in
 * the `(auth)` group instead, so the shell is never rendered — and never has
 * to guess from the pathname whether it should be there.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
