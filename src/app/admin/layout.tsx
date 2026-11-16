import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import AdminShell from "@/components/admin-shell";
import { getAdminUser } from "@/lib/auth/session";

/**
 * Admin screens live outside the `(app)` group on purpose: the learner shell
 * (navbar, sidebar, bottom tabs, achievement overlays) must not wrap them.
 * Unauthorized visitors are redirected to 404.
 */
export const metadata = {
  title: "Quản trị",
};

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const admin = await getAdminUser();
  if (!admin) {
    notFound();
  }

  return <AdminShell>{children}</AdminShell>;
}
