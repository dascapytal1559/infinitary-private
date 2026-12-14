import type { Theme } from "@shared/preferences";
import { useEffect, useState } from "react";

/**
 * This computer's own Light or Dark, or null until heard. The window cannot
 * ask its own `prefers-color-scheme`, which answers with the theme the app
 * pins (src/main/app.ts).
 */
export function useSystemMode(): Theme | null {
  const [mode, setMode] = useState<Theme | null>(null);
  useEffect(() => {
    let live = true;
    let pushed = false;
    const stop = window.infinitary.app.onSystemMode((read) => {
      pushed = true;
      setMode(read.mode);
    });
    void window.infinitary.app.systemMode().then(
      // A push that arrived first is newer than this answer.
      (read) => {
        if (live && !pushed) setMode(read.mode);
      },
      // A window with no answer marks no pick and leaves wearing to the main process.
      () => {},
    );
    return () => {
      live = false;
      stop();
    };
  }, []);
  return mode;
}
