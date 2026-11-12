import type { MetadataRoute } from "next";

/**
 * Read by the phone when Lexio is added to the home screen. `display:
 * "standalone"` is what drops Safari's URL bar and bottom toolbar once the
 * shortcut is opened, so the app fills the screen like a native install.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Lexio — Học từ vựng thông minh",
    short_name: "Lexio",
    description:
      "Học từ vựng, thành ngữ và cụm từ với flashcard, lịch ôn tập Vàng và mini game.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#fbf8f3",
    theme_color: "#fbf8f3",
    lang: "vi",
    icons: [
      // The 512px glyph covers Android/desktop installs; iOS picks up the
      // 180px touch icon that the `apple-icon.png` file convention already emits.
      { src: "/icon.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/apple-icon.png", sizes: "180x180", type: "image/png" },
    ],
  };
}
