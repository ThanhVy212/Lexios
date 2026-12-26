import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AppProviders } from "@/components/providers";
import splashScreens from "@/data/splash-screens.json";

export const metadata: Metadata = {
  title: {
    default: "Lexio — Học từ vựng thông minh",
    template: "%s · Lexio",
  },
  description:
    "Học 5.000+ từ vựng IELTS/TOEIC, thành ngữ và cụm từ với flashcard, lịch ôn tập Vàng, mini game và phát âm chuẩn.",
  applicationName: "Lexio",
  keywords: ["vocabulary", "IELTS", "TOEIC", "flashcard", "spaced repetition", "học từ vựng"],
  // Home-screen launches run without Safari's chrome. `capable` emits the
  // modern `mobile-web-app-capable` tag; iOS still honours the legacy
  // `apple-mobile-web-app-capable` one on older versions, so both are sent.
  appleWebApp: {
    capable: true,
    title: "Lexio",
    statusBarStyle: "default",
    // One portrait launch image per iPhone resolution, rendered by
    // `npm run splash`; without them an installed app boots into a blank frame.
    startupImage: splashScreens,
  },
  other: {
    "apple-mobile-web-app-capable": "yes",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Lets the shell reach the physical edges so `env(safe-area-inset-*)` — used
  // by the mobile tab bar — reports the home-indicator inset instead of 0.
  viewportFit: "cover",
  themeColor: "#fbf8f3",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" suppressHydrationWarning>
      <body className="antialiased">
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
