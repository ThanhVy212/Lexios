import Link from "next/link";
import { ArrowLeft, BookOpen, Compass, Home } from "lucide-react";

export const metadata = {
  title: "404 — Không tìm thấy trang",
};

export default function NotFound() {
  return (
    <div className="flex min-h-[85vh] flex-col items-center justify-center px-4 py-16 text-center">
      <div className="relative mx-auto flex h-28 w-28 items-center justify-center rounded-3xl bg-primary-soft text-primary shadow-[0_16px_32px_-12px_rgba(108,76,241,0.25)]">
        <Compass size={56} className="animate-[spin_12s_linear_infinite]" />
        <span className="absolute -bottom-2 -right-2 rounded-full border-2 border-paper bg-coral px-2.5 py-0.5 text-2xs font-extrabold uppercase tracking-wider text-white shadow-sm">
          404
        </span>
      </div>

      <h1 className="mt-6 font-display text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
        Không tìm thấy trang
      </h1>

      <p className="mx-auto mt-3 max-w-md text-sm font-medium leading-relaxed text-muted sm:text-base">
        Trang bạn đang tìm kiếm không tồn tại, đường dẫn đã thay đổi hoặc tài khoản của bạn không có quyền truy cập vào nội dung này.
      </p>

      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <Link
          href="/"
          className="inline-flex h-11 items-center gap-2 rounded-2xl bg-primary px-5 text-sm font-extrabold text-white shadow-[0_12px_24px_-10px_rgba(108,76,241,0.8)] transition-all hover:bg-primary-hover active:translate-y-0.5"
        >
          <Home size={16} /> Về trang chủ
        </Link>
        <Link
          href="/vocabulary"
          className="inline-flex h-11 items-center gap-2 rounded-2xl border border-line bg-paper px-5 text-sm font-extrabold text-ink transition-all hover:border-primary/40 hover:bg-primary-soft/50 active:translate-y-0.5"
        >
          <BookOpen size={16} /> Kho từ vựng
        </Link>
      </div>
    </div>
  );
}
