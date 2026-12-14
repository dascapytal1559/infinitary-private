import type { Theme } from "@shared/preferences";
import { nativeTheme, powerMonitor, systemPreferences } from "electron";
import type { SystemMode } from "./followSystemMode";

/**
 * The computer's own Light or Dark. `nativeTheme` reports the theme the app
 * pins on it (`themeSource`, ./app.ts), so a Mac is asked for the default its
 * appearance setting writes, which Auto writes too.
 *
 * Windows has only the mode of its own surfaces that the pin leaves alone, so a
 * Windows "Custom" mode, with apps and Windows set apart, follows Windows's.
 * Linux has nothing the pin leaves alone: ./app.ts lifts the pin there while
 * the look follows.
 */
export function systemMode(platform: NodeJS.Platform): SystemMode {
  const dark = (): boolean => {
    if (platform === "darwin")
      return systemPreferences.getUserDefault("AppleInterfaceStyle", "string") === "Dark";
    if (platform === "win32") return nativeTheme.shouldUseDarkColorsForSystemIntegratedUI;
    return nativeTheme.shouldUseDarkColors;
  };
  return {
    current: (): Theme => (dark() ? "dark" : "light"),
    subscribe(listener) {
      // A change made while the computer slept may send nothing on wake.
      powerMonitor.on("resume", listener);
      if (platform !== "darwin") {
        nativeTheme.on("updated", listener);
        return () => {
          powerMonitor.off("resume", listener);
          nativeTheme.off("updated", listener);
        };
      }
      const id = systemPreferences.subscribeNotification(
        "AppleInterfaceThemeChangedNotification",
        listener,
      );
      return () => {
        powerMonitor.off("resume", listener);
        systemPreferences.unsubscribeNotification(id);
      };
    },
  };
}
