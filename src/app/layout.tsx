import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AppProviders } from "@/components/providers";
import AppShell from "@/components/AppShell";

export const metadata: Metadata = {
  title: {
    default: "Lexio — Học từ vựng thông minh",
    template: "%s · Lexio",
  },
  description:
    "Học 5.000+ từ vựng IELTS/TOEIC, thành ngữ và cụm từ với flashcard, lịch ôn tập Vàng, mini game và phát âm chuẩn.",
  applicationName: "Lexio",
  keywords: ["vocabulary", "IELTS", "TOEIC", "flashcard", "spaced repetition", "học từ vựng"],
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#fbf8f3",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi">
      <body className="antialiased">
        <AppProviders>
          <AppShell>{children}</AppShell>
        </AppProviders>
      </body>
    </html>
  );
}
