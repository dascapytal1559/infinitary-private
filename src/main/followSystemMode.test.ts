import { ShellPreferencesService } from "@core/preferences/shellPreferences";
import { openDatabase } from "@core/storage/db";
import { SettingsStore } from "@core/storage/settingsStore";
import type { Theme } from "@shared/preferences";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import { followSystemMode } from "./followSystemMode";

// The captain's ask (INF-39's approved plan): the app detects the system's light and dark mode
// and wears the pick for it, at once and after every change.
describe("the window following the computer's mode", () => {
  it("saves the pick for the mode as the theme worn, on each change of mode or pick", async () => {
    const preferences = new ShellPreferencesService(
      new SettingsStore(openDatabase(scratchDir("infinitary-follow-"))),
      () => {},
    );
    preferences.setAppearance({
      ...preferences.get().appearance,
      themeFollow: { light: "one-light", dark: "dracula" },
    });
    let mode: Theme = "light";
    let changed = () => {};
    followSystemMode({
      preferences,
      system: {
        current: () => mode,
        subscribe: (listener) => {
          changed = listener;
          return () => {};
        },
      },
      save: (look) => preferences.setAppearance(look),
    });
    const worn = () => preferences.get().appearance.colorTheme;
    expect(worn()).toBe("one-light");

    mode = "dark";
    changed();
    expect(worn()).toBe("dracula");

    // A pick the first mate sets for the mode in force is worn without a change of mode.
    preferences.setAppearance({
      ...preferences.get().appearance,
      themeFollow: { light: "one-light", dark: "night-owl" },
    });
    await Promise.resolve();
    expect(worn()).toBe("night-owl");
  });
});
