import { describe, expect, it } from "vitest";
import type { Appearance } from "./preferences";
import { startFollowing, wornByMode } from "./themeFollow";

// The captain's ask (INF-39's approved plan): "select use system mode and we should be able to
// select a light mode and a dark mode separately. Or the same."
const TERMINAL = {
  id: "own-terminal",
  name: "Terminal",
  colors: {
    background: "#06140a",
    text: "#c8f7d2",
    accent: "#8dff9c",
    hot: "#ffb86c",
    danger: "#ff6b52",
    captain: "#b99aff",
  },
};

const following = (light: string, dark: string): Appearance => ({
  theme: "dark",
  ownColorThemes: [TERMINAL],
  themeFollow: { light, dark },
});

/** What the window wears: the base and any color theme over it. */
const worn = (look: Appearance) => ({ theme: look.theme, colorTheme: look.colorTheme });

describe("following the computer's light or dark mode", () => {
  it("wears the pick for the computer's mode", () => {
    const look = following("rose-pine-dawn", "dracula");
    expect(worn(wornByMode(look, "light"))).toEqual({
      theme: "light",
      colorTheme: "rose-pine-dawn",
    });
    expect(worn(wornByMode(look, "dark"))).toEqual({ theme: "dark", colorTheme: "dracula" });
  });

  it("takes any theme in either pick, on the theme's own base, the same one in both included", () => {
    const look = following("own-terminal", "own-terminal");
    for (const mode of ["light", "dark"] as const)
      expect(worn(wornByMode(look, mode))).toEqual({
        theme: "dark",
        colorTheme: "own-terminal",
      });
    expect(
      worn(wornByMode({ ...following("dark", "light"), colorTheme: "dracula" }, "light")),
    ).toEqual({ theme: "dark", colorTheme: undefined });
  });

  it("wears the mode's plain colors for a pick it cannot draw", () => {
    const look = following("own-removed", "own-removed");
    expect(worn(wornByMode(look, "light"))).toEqual({ theme: "light", colorTheme: undefined });
    expect(worn(wornByMode(look, "dark"))).toEqual({ theme: "dark", colorTheme: undefined });
  });

  it("leaves a look that does not follow as it is", () => {
    const look: Appearance = { theme: "dark", colorTheme: "dracula" };
    expect(wornByMode(look, "light")).toEqual(look);
  });

  it("puts the theme worn in its base's pick when turned on", () => {
    expect(startFollowing({ theme: "dark", colorTheme: "dracula" }).themeFollow).toEqual({
      light: "light",
      dark: "dracula",
    });
    expect(startFollowing({ theme: "light", colorTheme: "one-light" }).themeFollow).toEqual({
      light: "one-light",
      dark: "dark",
    });
  });
});
