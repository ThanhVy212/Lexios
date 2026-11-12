import type { Metadata } from "next";
import { AuthPage } from "@/components/AuthForm";

export const metadata: Metadata = { title: "Đăng nhập" };

interface SignInPageProps {
  searchParams: Promise<{ next?: string; error?: string }>;
}

export default async function SignInPage({ searchParams }: SignInPageProps) {
  const { next, error } = await searchParams;
  return <AuthPage mode="signin" nextPath={next} errorCode={error} />;
}
