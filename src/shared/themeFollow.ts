import { z } from "zod";
import { colorThemeSchema, shownTheme, themeOf } from "./colorThemes";
import type { Appearance, Theme } from "./preferences";

/**
 * Following the computer (docs/themes.md): a theme to wear while the computer
 * is in Light and one while it is in Dark. Each is "light", "dark", or a
 * built-in or own color theme's id, and either may hold any of them.
 */
export const themeFollowSchema = z.strictObject({
  light: colorThemeSchema,
  dark: colorThemeSchema,
});
export type ThemeFollow = z.infer<typeof themeFollowSchema>;

/**
 * The look wearing `choice`, saved on its base. A name this build cannot draw
 * wears `fallback`'s plain colors, as a removed own theme in a pick does.
 */
export function wearingChoice(look: Appearance, choice: string, fallback: Theme): Appearance {
  const { colorTheme: _was, ...plain } = look;
  if (choice === "dark" || choice === "light") return { ...plain, theme: choice };
  const worked = themeOf(choice, look.ownColorThemes);
  return worked
    ? { ...plain, theme: worked.base, colorTheme: choice }
    : { ...plain, theme: fallback };
}

/** The look to wear while the computer is in `mode`: its pick's, or the look itself when not following. */
export function wornByMode(look: Appearance, mode: Theme): Appearance {
  return look.themeFollow ? wearingChoice(look, look.themeFollow[mode], mode) : look;
}

/**
 * Following turned on: the picks kept from before come back. With none kept,
 * the theme worn goes in its base's pick, and the other pick is plain.
 */
export function startFollowing(look: Appearance): Appearance {
  if (look.themeFollow) return look;
  const { themePicks, ...rest } = look;
  if (themePicks) return { ...rest, themeFollow: themePicks };
  const worn = shownTheme(look.colorTheme, look.theme, look.ownColorThemes) ?? look.theme;
  return { ...look, themeFollow: { light: "light", dark: "dark", [look.theme]: worn } };
}

/** Following turned off: what is worn stays, and the picks are kept for the next time it is on. */
export function stopFollowing(look: Appearance): Appearance {
  const { themeFollow, ...rest } = look;
  return themeFollow ? { ...rest, themePicks: themeFollow } : rest;
}

/** The picks with each one `gone` names back to its own plain Light or Dark. */
export function withoutPicks(follow: ThemeFollow, gone: (pick: string) => boolean): ThemeFollow {
  return {
    light: gone(follow.light) ? "light" : follow.light,
    dark: gone(follow.dark) ? "dark" : follow.dark,
  };
}
