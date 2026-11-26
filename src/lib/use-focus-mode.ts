"use client";

import { useEffect } from "react";

/**
 * Immersive session mode for phones. While a study, review or game session is
 * running, the app chrome slides away so the card and its answer controls own
 * the whole viewport. `globals.css` reads the `data-focus` flag; desktop keeps
 * the sidebar and navbar untouched.
 */
export function useFocusMode(active: boolean) {
  useEffect(() => {
    const root = document.documentElement;
    if (active) {
      root.dataset.focus = "1";
      if (typeof window !== "undefined") {
        window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      }
    } else {
      delete root.dataset.focus;
    }
    return () => {
      delete root.dataset.focus;
    };
  }, [active]);
}
