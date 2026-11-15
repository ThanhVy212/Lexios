import type { ReactNode } from "react";
import AdminShell from "@/components/admin-shell";

/**
 * Admin screens live outside the `(app)` group on purpose: the learner shell
 * (navbar, sidebar, bottom tabs, achievement overlays) must not wrap them.
 */
export const metadata = {
  title: "Quản trị",
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <AdminShell>{children}</AdminShell>;
}
