import type { Metadata } from "next";
import { AuthPage } from "@/components/AuthForm";
import { safeNextPath } from "@/lib/safe-redirect";

export const metadata: Metadata = { title: "Tạo tài khoản" };

interface SignUpPageProps {
  searchParams: Promise<{ next?: string; error?: string }>;
}

export default async function SignUpPage({ searchParams }: SignUpPageProps) {
  const { next, error } = await searchParams;
  return <AuthPage mode="signup" nextPath={safeNextPath(next)} errorCode={error} />;
}
