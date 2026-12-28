import { z } from "zod";
import type { ActionLine } from "./actions";
import { BUILT_IN_THEME_IDS, BUILT_IN_THEMES, isBuiltInTheme, themeOf } from "./colorThemes";
import {
  checkOwnTheme,
  findOwnTheme,
  noOwnTheme,
  type OwnThemeAsk,
  ownThemeAskSchema,
  THEME_COLOR_JOBS,
} from "./ownColorThemes";
import type { OwnList } from "./ownList";
import { type Appearance, type Theme, themeSchema } from "./preferences";
import { ownColorThemesValue, themeChoiceValue } from "./settingValues";
import { startFollowing, stopFollowing, type ThemeFollow, wearingChoice } from "./themeFollow";

/** What the theme line takes beside the person's own: Dark, Light, or a built-in color theme's id (docs/themes.md). */
const THEME_CHOICES: readonly string[] = ["dark", "light", ...BUILT_IN_THEME_IDS];

// An own theme's id is checked against the look in toRequest, which alone reads the saved ones.
const choiceSchema = z
  .string()
  .refine((id) => THEME_CHOICES.includes(id) || id.startsWith("own-"), {
    // i18n-exempt: served to the first mate, a model, never shown
    message: `Choose one of ${THEME_CHOICES.join(", ")}, or an own- id the own-theme line names.`,
  });
const themeChoiceSchema = z.strictObject({
  theme: choiceSchema.optional(),
  follow: z.boolean().optional(),
  light: choiceSchema.optional(),
  dark: choiceSchema.optional(),
});
type ThemeAsk = z.infer<typeof themeChoiceSchema>;
type ThemeRead = ThemeAsk & { name?: string; lightName?: string; darkName?: string };

/** The base a named theme sits on, or a refusal naming every theme there is. */
function baseOf(look: Appearance, theme: string): Theme {
  if (theme === "dark" || theme === "light") return themeSchema.parse(theme);
  const worked = themeOf(theme, look.ownColorThemes);
  if (worked) return worked.base;
  throw new Error(
    // i18n-exempt: served to the first mate, a model, never shown
    `No theme ${theme}. Themes: ${[...THEME_CHOICES, ...(look.ownColorThemes ?? []).map((own) => own.id)].join(", ")}.`,
  );
}

const themeName = (id: string | undefined, own: string | undefined) =>
  isBuiltInTheme(id) ? BUILT_IN_THEMES[id].name : (own ?? id);

/** Settings → Appearance's Theme row as the first mate's line (primitives/app-actions.md). */
export const themeLines = {
  theme: {
    fields: ["theme", "colorTheme", "themeFollow", "themePicks"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: themeChoiceSchema,
    // i18n-exempt: served to the first mate, a model, never shown
    line: `The window's color theme when asked, preserving size, window wash and crew model names: dark, light, a built-in theme by its id (${BUILT_IN_THEME_IDS.map((id) => `${id} for ${BUILT_IN_THEMES[id].name}`).join(", ")}), or one of the person's own by its id (own-theme). follow true wears a light pick while that computer is in Light and a dark pick while it is in Dark; follow false stops and keeps what is worn. light and dark set those picks, any theme in either, the same one too. While following, give theme for a theme asked for with no pick named: it goes in the pick of its base. Each computer's window keeps its own; the phone keeps its own Theme setting.`,
    // A color theme saves its base as the theme, so whatever knows only Dark and Light follows it.
    // While following, only the picks are set here: the window's own computer wears the one
    // for its mode (src/main/followSystemMode.ts).
    toRequest: (v, c) => {
      const look = c as Appearance;
      const { theme, follow, light, dark } = v as ThemeAsk;
      if (theme === undefined && follow === undefined && light === undefined && dark === undefined)
        // i18n-exempt: served to the first mate, a model, never shown
        throw new Error("Give theme, follow, light or dark.");
      const picks = Object.fromEntries(
        Object.entries({ light, dark }).filter(([, pick]) => pick !== undefined),
      );
      for (const pick of Object.values(picks)) baseOf(look, pick as string);
      if (!(follow ?? look.themeFollow !== undefined)) {
        if (light !== undefined || dark !== undefined)
          // i18n-exempt: served to the first mate, a model, never shown
          throw new Error("light and dark are the picks while following: give follow true too.");
        const off = stopFollowing(look);
        return [theme === undefined ? off : wearingChoice(off, theme, baseOf(look, theme))];
      }
      const on = startFollowing(look);
      return [
        {
          ...on,
          themeFollow: {
            ...(on.themeFollow as ThemeFollow),
            ...(theme === undefined ? {} : { [baseOf(look, theme)]: theme }),
            ...picks,
          },
        },
      ];
    },
    readValue: themeChoiceValue,
    done: (v) => {
      const read = v as ThemeRead;
      // The value holds follow and its picks only while following (themeChoiceValue).
      if ("follow" in read)
        // i18n-exempt: answered to the first mate, a model, never shown
        return `following the computer: ${themeName(read.light, read.lightName)} in Light, ${themeName(read.dark, read.darkName)} in Dark`;
      return `switched to the ${themeName(read.theme, read.name)} theme`;
    },
  },
  // A person's own color themes (docs/themes.md, "Your own themes"), one list
  // every computer's window shows. The theme is six colors and a look of five
  // values the app checks here, never code; the window works out every token
  // from them, so a color written here is only a seed.
  "own-theme": {
    fields: ["themes"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:own-list:set",
    current: "inf:settings:own-list:get",
    value: z.strictObject({
      save: ownThemeAskSchema
        .optional()
        .describe("A theme to save under its name, replacing one of that name"),
      remove: z.string().min(1).max(40).optional().describe("A saved theme's name or id to remove"),
    }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: `Make a color theme a person describes as their own, or remove one, when asked. Saving keeps it under its name in the one list of own themes every computer's window shows, and saving under a saved theme's name changes that theme; removing takes it off every computer, and a window wearing it goes back to Dark or Light. Saving does not wear it: to wear it, use the theme line with its id, at the window the person asked from. A theme is six colors, each #rrggbb: ${Object.entries(
      THEME_COLOR_JOBS,
    )
      .map(([job, words]) => `${job} (${words})`)
      .join(
        ", ",
      )}. Start from dark, light or a built-in theme with like and give only the colors the words change, or give background and accent at least; a color left out comes from like, else from Dark or Light. A theme may also set the app's look, only what the words ask: look.corners (0 square to 24 px at a card), look.lines (borders, 0 to 100; 40 usual), look.glow (0 to 100, the usual), look.quietText (card paragraphs and secondary words: #rrggbb, or text for as bright as text) and look.scrollBar (width 2 to 12 px and color, drawn where the system shows scroll bars). For words about the look alone, such as square corners or whiter card text, change the own theme the window wears, else save one like the theme it wears, and wear it, all without asking. Status dots stay round, and spacing, pictures and style sheets are not part of a theme. The app keeps every color, field outline, the focus ring and the bar readable by moving lightness only; the value's moved names what it moved in a theme, so tell the person. It refuses a theme whose accent, hot and danger are too close to tell apart, naming them: choose hues further apart and save again. The current value names the saved themes; to change one, read it whole with app_state read theme.own-theme and save it changed, its look included: saving replaces both.`,
    toRequest: (v, current) => {
      const list = current as OwnList;
      const saved = list.themes;
      const save = v.save as OwnThemeAsk | undefined;
      const remove = v.remove as string | undefined;
      // i18n-exempt: served to the first mate, a model, never shown
      const oneOf = () => new Error("Give save or remove, one of them.");
      if (save && remove !== undefined) throw oneOf();
      if (save) {
        const checked = checkOwnTheme(save);
        if ("refusal" in checked) throw new Error(checked.refusal);
        const { theme } = checked;
        const at = saved.findIndex((own) => own.id === theme.id);
        const themes =
          at === -1 ? [...saved, theme] : saved.map((own, i) => (i === at ? theme : own));
        return [{ ...list, themes }];
      }
      if (remove === undefined) throw oneOf();
      const gone = findOwnTheme(saved, remove);
      if (!gone) throw new Error(noOwnTheme(remove, saved));
      return [{ ...list, themes: saved.filter((own) => own !== gone) }];
    },
    readValue: ownColorThemesValue,
    // The value names the themes alone, so a theme saved again under its name
    // reads the same before and after: the trail compares the whole themes.
    trailOf: (_args, result, before) =>
      JSON.stringify((before as OwnList | null)?.themes ?? []) ===
      JSON.stringify((result as OwnList).themes)
        ? null
        : ownColorThemesValue(result),
    // The Activity line reads the value as it stands after the change.
    done: (v) => {
      const names = ((v.saved ?? []) as { name: string }[]).map((own) => own.name);
      // i18n-exempt: an Activity line in English, as the own-style line's (src/shared/ambientActions.ts)
      return names.length > 0
        ? `your own color themes: ${names.join(", ")}`
        : "no own color themes saved";
    },
  },
} as const satisfies Record<string, ActionLine>;
