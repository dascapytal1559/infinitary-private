import type { Appearance, ShellPreferences, Theme } from "@shared/preferences";
import { wornByMode } from "@shared/themeFollow";

/** This computer's own Light or Dark (./systemMode.ts). */
export type SystemMode = {
  current(): Theme;
  subscribe(listener: () => void): () => void;
};

/**
 * Keeps a look that follows the computer wearing the pick for its mode
 * (docs/themes.md, "Following the computer"): saved as the worn theme, so
 * everything that reads the look needs nothing new. It acts on a change of
 * mode and on a change of the look, such as a pick the first mate set.
 */
export function followSystemMode({
  preferences,
  system,
  save,
}: {
  preferences: {
    get(): Pick<ShellPreferences, "appearance">;
    subscribe(listener: () => void): () => void;
  };
  system: SystemMode;
  save: (look: Appearance) => unknown;
}): () => void {
  const wear = () => {
    const look = preferences.get().appearance;
    if (!look.themeFollow) return;
    const worn = wornByMode(look, system.current());
    if (worn.theme === look.theme && worn.colorTheme === look.colorTheme) return;
    void (async () => save(worn))().catch((error) =>
      // The next change of mode or look tries again.
      console.warn("The theme could not follow the computer's mode", error),
    );
  };
  wear();
  // A write made inside the look's own push would reach later followers
  // before the older value this push is still handing them.
  const stopLook = preferences.subscribe(() => queueMicrotask(wear));
  const stopMode = system.subscribe(wear);
  return () => {
    stopLook();
    stopMode();
  };
}
