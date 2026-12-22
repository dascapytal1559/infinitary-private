import type { SavedOwnStyle } from "@shared/ambientOwn";
import { themeOf } from "@shared/colorThemes";
import type { FontChoices, FontSlot } from "@shared/fonts";
import type { SavedOwnTheme } from "@shared/ownColorThemes";
import type { OwnListRemoval } from "@shared/ownList";
import {
  type Appearance,
  type CardView,
  type CrewGrouping,
  type CrewLabels,
  type CrewMotion,
  type CrewSpotlight,
  crewMotionOf,
  crewLabelsOf,
  DEFAULT_AMBIENT_STYLE,
  DEFAULT_AMBIENT_VOLUME,
  DEFAULT_APPEARANCE,
  DEFAULT_CREW_LABELS,
  DEFAULT_CREW_MOTION,
  DEFAULT_PANEL_SPACING,
  type DefaultCardSize,
  type DependencyArrows,
  type ProjectLabels,
  type QueuedRows,
  type SettingsPlace,
  type Theme,
  type UiSize,
} from "@shared/preferences";
import {
  startFollowing,
  stopFollowing,
  type ThemeFollow,
  withoutPicks,
  wornByMode,
} from "@shared/themeFollow";
import { DEFAULT_USAGE_UNIT, type UsageUnit } from "@shared/usage";
import type { UsageWrappedSaved } from "@shared/wrappedPicture";
import { isCardOverlayPage } from "../overlay/overlayPage";
import { SettingSave } from "../settings/settingSave";
import { forgetConversationVisit } from "./conversationVisit";
import { LIST_LEAST, stackOf } from "./stack";
import { moveTo } from "./stackActions";
import type { ShellGet, ShellSet, ShellState } from "./store";

/** One appearance choice, named as the control that writes it. */
export type AppearanceChoice = keyof Appearance;

/**
 * The window's look. The theme and the rest are a persisted PREFERENCE, not
 * window state: the core defines and holds them (src/shared/preferences.ts),
 * and they are only mirrored here so the tree can read them synchronously.
 */
export type AppearanceSlice = {
  /** Dark or Light; with a color theme chosen, that theme's base. */
  theme: Theme;
  /**
   * The color theme over the base, as saved, or null for plain Dark or Light
   * (docs/themes.md). A name this build lacks stays saved and shows the base.
   */
  colorTheme: string | null;
  /** Picks a built-in or own color theme with its base; Dark and Light go through `setTheme`. */
  setColorTheme: (id: string) => void;
  /** The light and dark picks while the window follows the computer, or null when it does not. */
  themeFollow: ThemeFollow | null;
  /** The picks kept while not following, which turning it on brings back. */
  themePicks: ThemeFollow | null;
  /** Turns following on or off; `mode` is the computer's own, when known (docs/themes.md). */
  setThemeFollow: (on: boolean, mode: Theme | null) => void;
  /** Puts a theme in one pick while following. */
  setThemePick: (slot: Theme, choice: string, mode: Theme | null) => void;
  /** The person's own color themes, which the first mate makes (docs/themes.md, "Your own themes"). */
  ownColorThemes: SavedOwnTheme[];
  /** Removes one of the person's own themes; a window wearing it keeps its base. */
  removeOwnColorTheme: (id: string) => void;
  defaultCardSize: DefaultCardSize;
  setDefaultCardSize: (size: DefaultCardSize) => void;
  /** Keep cards maximized: a maximize or restore carries to every card (docs/renderer.md). */
  keepCardsMaximized: boolean;
  setKeepCardsMaximized: (on: boolean) => void;
  /** Whether the last maximize or restore, while Keep cards maximized is on, maximized a card. */
  cardsMaximized: boolean;
  setCardsMaximized: (maximized: boolean) => void;
  size: UiSize;
  setSize: (size: UiSize) => void;
  washStrength: number;
  /** What each crewmate's label shows (docs/crew-orbits.md, "Crew labels"). */
  crewLabels: CrewLabels;
  dependencyArrows: DependencyArrows;
  queuedRows: QueuedRows;
  /** The fork features starred in Settings → Features, by name. */
  starredForkFeatures: string[];
  /** Stars the named fork feature, or unstars it. */
  toggleForkFeatureStar: (name: string) => void;
  /** How the crew animation groups the crew (docs/crew-orbits.md, "Grouping the crew"). */
  crewGrouping: CrewGrouping;
  /** What names a project group on the home page (docs/crew-orbits.md, "Project suns"). */
  projectLabels: ProjectLabels;
  /** The scene's size and each crew orbit's speed, ring size and stretch on the home page (docs/crew-orbits.md, "Crew motion"). */
  crewMotion: CrewMotion;
  /** Which crew the home page keeps in full light (docs/crew-orbits.md, "Spotlight"). */
  crewSpotlight: CrewSpotlight;
  /** Whether the main stage shows the stack or the list of its cards (docs/renderer.md, "The list view"). */
  cardView: CardView;
  /** Where Settings opens: a card on the stage or the whole window (docs/renderer.md, "Where Settings opens"). */
  settingsPlace: SettingsPlace;
  /** The space between rail panels, in pixels at 100% size (docs/renderer.md, "Panel spacing"). */
  panelSpacing: number;
  /** Whether a wide window shows the views side by side as columns (docs/renderer.md, "Side-by-side views"). */
  sideBySideViews: boolean;
  /**
   * Whether each side of the window shows its panels; a side that is off gives
   * its room to the stage (docs/renderer.md, "Sides").
   */
  leftSide: boolean;
  rightSide: boolean;
  /**
   * Whether the ambient music plays, and how loud, 0-100 (docs/ambient-music.md):
   * one on/off for the sound button, its key and Settings' switch.
   */
  ambientMusic: boolean;
  ambientPlaysWhenAway: boolean;
  ambientVolume: number;
  /**
   * The style it plays, as saved: a name this build lacks stays saved and
   * plays the default (`ambientStyleOf`).
   */
  ambientStyle: string;
  /** The person's own styles, which the first mate writes (docs/ambient-music.md, "Your own styles"). */
  ambientOwnStyles: SavedOwnStyle[];
  /** How Settings → Usage shows every amount, remembered by the core (docs/usage.md). */
  usageUnit: UsageUnit;
  /** The Wrapped view's last options as saved, or null before any (docs/usage.md, "Wrapped"). */
  usageWrapped: UsageWrappedSaved | null;
  /** The local day Wrapped last opened, or null before any (docs/usage.md, "The December door"). */
  usageWrappedOpened: string | null;
  /**
   * The language the captain chose in Settings → Appearance, or null to
   * follow the computer (docs/i18n.md, "The language choice").
   */
  language: string | null;
  setLanguage: (language: string | null) => void;
  /**
   * The fonts the captain chose for the app, reading and code; a slot left
   * out is Infinitary's own (docs/fonts.md).
   */
  fonts: FontChoices;
  /** Chooses one slot's font, or Infinitary's own for null. */
  setFont: (slot: FontSlot, family: string | null) => void;
  /**
   * Why the last appearance write was refused, beside the control that made
   * it, while the window shows the saved look again. The next write clears it.
   */
  appearanceError: { choice: AppearanceChoice; message: string } | null;
  /** The core's saved look, pushed or read: the one way it reaches the window. */
  applyAppearance: (appearance: Appearance) => void;
  /** Reads the saved look again, as each Settings view that shows it opens. */
  refreshAppearance: () => void;
  setTheme: (theme: Theme) => void;
  setWashStrength: (strength: number) => void;
  setCrewLabels: (labels: CrewLabels) => void;
  setDependencyArrows: (side: DependencyArrows) => void;
  setQueuedRows: (lines: QueuedRows) => void;
  setCrewGrouping: (grouping: CrewGrouping) => void;
  setProjectLabels: (labels: ProjectLabels) => void;
  setCardView: (view: CardView) => void;
  setSettingsPlace: (place: SettingsPlace) => void;
  setPanelSpacing: (spacing: number) => void;
  setSideBySideViews: (on: boolean) => void;
  setSide: (side: "left" | "right", on: boolean) => void;
  setAmbientMusic: (on: boolean) => void;
  setAmbientPlaysWhenAway: (plays: boolean) => void;
  setAmbientVolume: (volume: number) => void;
  setAmbientStyle: (style: string) => void;
  /** Removes one of the person's own styles; the default plays if it was playing. */
  removeAmbientOwnStyle: (id: string) => void;
  setUsageUnit: (unit: UsageUnit) => void;
  setUsageWrapped: (choices: UsageWrappedSaved) => void;
  /** Keeps `day` as the day Wrapped last opened, unless it is already that day. */
  markWrappedOpened: (day: string) => void;
};

/** The window's state for a saved look. Idempotent, so an echo of its own write is a no-op. */
function lookOf(s: ShellState, appearance: Appearance): Partial<ShellState> {
  const overlay = isCardOverlayPage();
  const look = {
    theme: appearance.theme,
    colorTheme: appearance.colorTheme ?? null,
    themeFollow: appearance.themeFollow ?? null,
    themePicks: appearance.themePicks ?? null,
    ownColorThemes: appearance.ownColorThemes ?? NO_OWN_THEMES,
    defaultCardSize: appearance.defaultCardSize ?? "usual",
    keepCardsMaximized: appearance.keepCardsMaximized ?? false,
    cardsMaximized: appearance.cardsMaximized ?? false,
    size: appearance.size ?? 100,
    washStrength: appearance.washStrength ?? DEFAULT_APPEARANCE.washStrength ?? 0,
    crewLabels: crewLabelsOf(appearance),
    dependencyArrows: appearance.dependencyArrows ?? "right",
    queuedRows: appearance.queuedRows ?? "one",
    starredForkFeatures: appearance.starredForkFeatures ?? NO_STARS,
    crewGrouping: appearance.crewGrouping ?? "computer",
    projectLabels: appearance.projectLabels ?? "icons",
    crewMotion: crewMotionOf(appearance.crewMotion),
    crewSpotlight: appearance.crewSpotlight ?? "everyone",
    // The card overlay always shows the stack, one card alone, whatever view
    // the window keeps (docs/card-overlay.md). A save starts from the look on
    // disk, never from these, so the overlay leaves the window's look as it is.
    cardView: overlay ? "stack" : (appearance.cardView ?? "stack"),
    settingsPlace: appearance.settingsPlace ?? "card",
    panelSpacing: appearance.panelSpacing ?? DEFAULT_PANEL_SPACING,
    sideBySideViews: overlay ? false : (appearance.sideBySideViews ?? true),
    // The overlay draws one card and no panels, so a side is never off there.
    leftSide: overlay ? true : (appearance.leftSide ?? true),
    rightSide: overlay ? true : (appearance.rightSide ?? true),
    ambientMusic: appearance.ambientMusic ?? false,
    ambientPlaysWhenAway: appearance.ambientPlaysWhenAway ?? false,
    ambientVolume: appearance.ambientVolume ?? DEFAULT_AMBIENT_VOLUME,
    ambientStyle: appearance.ambientStyle ?? DEFAULT_AMBIENT_STYLE,
    ambientOwnStyles: appearance.ambientOwnStyles ?? NO_OWN_STYLES,
    usageUnit: appearance.usageUnit ?? DEFAULT_USAGE_UNIT,
    usageWrapped: appearance.usageWrapped ?? null,
    usageWrappedOpened: appearance.usageWrappedOpened ?? null,
    language: appearance.language ?? null,
    fonts: appearance.fonts ?? NO_FONTS,
  } satisfies Partial<ShellState>;
  return Object.fromEntries(
    Object.entries(look).filter(([key, value]) =>
      key === "fonts" ||
      key === "ambientOwnStyles" ||
      key === "ownColorThemes" ||
      key === "themeFollow" ||
      key === "themePicks" ||
      key === "starredForkFeatures" ||
      key === "crewMotion" ||
      key === "usageWrapped"
        ? JSON.stringify(s[key]) !== JSON.stringify(value)
        : s[key as keyof typeof look] !== value,
    ),
  );
}

/**
 * The rails' gap (design/styles.css): the default leaves the stylesheet's own
 * `--space-3`, so a look that never chose a spacing draws as it always did.
 */
function paintPanelSpacing(spacing: number): void {
  const root = document.documentElement.style;
  if (spacing === DEFAULT_PANEL_SPACING) root.removeProperty("--panel-spacing");
  else root.setProperty("--panel-spacing", `${spacing}px`);
}

const NO_FONTS: FontChoices = {};
/** No fork feature starred. */
const NO_STARS: string[] = [];
/** No own style saved. */
const NO_OWN_STYLES: SavedOwnStyle[] = [];
/** No own color theme saved. */
const NO_OWN_THEMES: SavedOwnTheme[] = [];

export function appearanceSlice(set: ShellSet, get: ShellGet): AppearanceSlice {
  /** The choice whose write is running, so a refusal is told beside its own control. */
  let appearanceChoice: AppearanceChoice | null = null;

  /**
   * The one ordered writer of the look (../settings/settingSave.ts). A control
   * shows its choice at once; a refused write says why beside it, and the
   * window takes the saved look again. Only the last answer of a run of writes
   * is applied - the wash slider sends one per step - and a push from the core
   * gives way to the answers still owed.
   */
  const appearanceSave = new SettingSave<Appearance>(
    () => window.infinitary.settings.getAppearance(),
    (state) => {
      const s = get();
      const appearanceError =
        state.error && appearanceChoice ? { choice: appearanceChoice, message: state.error } : null;
      const change: Partial<ShellState> = {
        ...(!state.saving && state.value ? lookOf(s, state.value) : {}),
        ...(appearanceError?.choice !== s.appearanceError?.choice ||
        appearanceError?.message !== s.appearanceError?.message
          ? { appearanceError }
          : {}),
      };
      if (Object.keys(change).length > 0) set(change);
      if (!state.saving && state.value) {
        const { washStrength, panelSpacing } = get();
        document.documentElement.style.setProperty("--wash-strength", `${washStrength}%`);
        paintPanelSpacing(panelSpacing);
      }
    },
  );

  /**
   * Writes one choice over the whole saved look (a Mac controlling another
   * keeps the look as sent, src/main/view/viewLook.ts), never over a choice
   * still shown but not saved: the wash after a refused theme keeps the saved theme.
   */
  function saveAppearance(
    choice: AppearanceChoice,
    change: Partial<Appearance>,
    removal?: OwnListRemoval,
  ): void {
    void appearanceSave.save(async () => {
      appearanceChoice = choice;
      // Remove takes the item off the one list before this window's pick that
      // gave way is saved, so the save's answer never brings it back. A window
      // facing a first mate from before the one list keeps its own, which the
      // save then carries.
      if (removal) await window.infinitary.settings.removeOwn(removal);
      const s = get();
      const saved = appearanceSave.state.value ?? {
        theme: s.theme,
        ...(s.colorTheme ? { colorTheme: s.colorTheme } : {}),
        ...(s.themeFollow ? { themeFollow: s.themeFollow } : {}),
        ...(s.themePicks ? { themePicks: s.themePicks } : {}),
        ownColorThemes: s.ownColorThemes,
        defaultCardSize: s.defaultCardSize,
        keepCardsMaximized: s.keepCardsMaximized,
        cardsMaximized: s.cardsMaximized,
        size: s.size,
        washStrength: s.washStrength,
        showCrewModelNames: s.crewLabels !== "off",
        crewLabels: s.crewLabels,
        dependencyArrows: s.dependencyArrows,
        queuedRows: s.queuedRows,
        starredForkFeatures: s.starredForkFeatures,
        crewGrouping: s.crewGrouping,
        projectLabels: s.projectLabels,
        crewMotion: s.crewMotion,
        crewSpotlight: s.crewSpotlight,
        cardView: s.cardView,
        settingsPlace: s.settingsPlace,
        panelSpacing: s.panelSpacing,
        sideBySideViews: s.sideBySideViews,
        leftSide: s.leftSide,
        rightSide: s.rightSide,
        ambientMusic: s.ambientMusic,
        ambientPlaysWhenAway: s.ambientPlaysWhenAway,
        ambientVolume: s.ambientVolume,
        ambientStyle: s.ambientStyle,
        ambientOwnStyles: s.ambientOwnStyles,
        usageUnit: s.usageUnit,
        ...(s.usageWrapped ? { usageWrapped: s.usageWrapped } : {}),
        ...(s.usageWrappedOpened ? { usageWrappedOpened: s.usageWrappedOpened } : {}),
        ...(s.language ? { language: s.language } : {}),
        ...(Object.keys(s.fonts).length > 0 ? { fonts: s.fonts } : {}),
      };
      return window.infinitary.settings.setAppearance({ ...saved, ...change });
    });
  }

  /** The part of the look the theme choices are worked out from. */
  const lookShown = (s: ShellState): Appearance => ({
    theme: s.theme,
    ownColorThemes: s.ownColorThemes,
    ...(s.colorTheme ? { colorTheme: s.colorTheme } : {}),
    ...(s.themeFollow ? { themeFollow: s.themeFollow } : {}),
    ...(s.themePicks ? { themePicks: s.themePicks } : {}),
  });

  /** Shows and saves the worn theme and the picks together, so neither is ever saved without the other. */
  function saveThemes(choice: AppearanceChoice, look: Appearance): void {
    const { theme, colorTheme, themeFollow, themePicks } = look;
    set({
      theme,
      colorTheme: colorTheme ?? null,
      themeFollow: themeFollow ?? null,
      themePicks: themePicks ?? null,
    });
    saveAppearance(choice, { theme, colorTheme, themeFollow, themePicks });
  }

  return {
    // Replaced before the first render by the core's own value
    // (./preferences); the default is only what an unread core would say.
    theme: DEFAULT_APPEARANCE.theme,
    colorTheme: null,
    themeFollow: null,
    themePicks: null,
    ownColorThemes: NO_OWN_THEMES,
    defaultCardSize: "usual",
    keepCardsMaximized: false,
    cardsMaximized: false,
    size: 100,
    washStrength: DEFAULT_APPEARANCE.washStrength ?? 0,
    crewLabels: DEFAULT_CREW_LABELS,
    dependencyArrows: "right",
    queuedRows: "one",
    starredForkFeatures: NO_STARS,
    crewGrouping: "computer",
    projectLabels: "icons",
    crewMotion: DEFAULT_CREW_MOTION,
    crewSpotlight: "everyone",
    cardView: "stack",
    settingsPlace: "card",
    panelSpacing: DEFAULT_PANEL_SPACING,
    sideBySideViews: true,
    leftSide: true,
    rightSide: true,
    ambientMusic: false,
    ambientPlaysWhenAway: false,
    ambientVolume: DEFAULT_AMBIENT_VOLUME,
    ambientStyle: DEFAULT_AMBIENT_STYLE,
    ambientOwnStyles: NO_OWN_STYLES,
    usageUnit: DEFAULT_USAGE_UNIT,
    usageWrapped: null,
    usageWrappedOpened: null,
    language: null,
    fonts: NO_FONTS,
    appearanceError: null,
    applyAppearance: (appearance) => appearanceSave.apply(appearance),
    refreshAppearance: () => {
      void appearanceSave.refresh();
    },
    // The picker shows the choice at once, as every other control does; the
    // window's zoom follows only the size the core saved (src/main/windowSize.ts).
    setSize: (size) => {
      set({ size });
      saveAppearance("size", { size });
    },
    setDefaultCardSize: (defaultCardSize) => {
      set({ defaultCardSize });
      saveAppearance("defaultCardSize", { defaultCardSize });
    },
    // Turning it either way starts from restored, so it never maximizes a card on its own.
    setKeepCardsMaximized: (keepCardsMaximized) => {
      set({ keepCardsMaximized, cardsMaximized: false });
      saveAppearance("keepCardsMaximized", { keepCardsMaximized, cardsMaximized: false });
    },
    setCardsMaximized: (cardsMaximized) => {
      set({ cardsMaximized });
      saveAppearance("cardsMaximized", { cardsMaximized });
    },
    // Dark or Light is a look with no color theme: the core removes the saved one.
    setTheme: (theme) => {
      set({ theme, colorTheme: null });
      saveAppearance("theme", { theme, colorTheme: undefined });
    },
    setColorTheme: (colorTheme) => {
      const theme = themeOf(colorTheme, get().ownColorThemes)?.base;
      if (!theme) return;
      set({ theme, colorTheme });
      saveAppearance("theme", { theme, colorTheme });
    },
    setThemeFollow: (on, mode) => {
      const look = lookShown(get());
      const next = on ? startFollowing(look) : stopFollowing(look);
      saveThemes("themeFollow", mode ? wornByMode(next, mode) : next);
    },
    setThemePick: (slot, choice, mode) => {
      const look = lookShown(get());
      if (!look.themeFollow) return;
      const next = { ...look, themeFollow: { ...look.themeFollow, [slot]: choice } };
      saveThemes("theme", mode ? wornByMode(next, mode) : next);
    },
    removeOwnColorTheme: (id) => {
      const s = get();
      const ownColorThemes = s.ownColorThemes.filter((theme) => theme.id !== id);
      const colorTheme = s.colorTheme === id ? null : s.colorTheme;
      const themeFollow = s.themeFollow && withoutPicks(s.themeFollow, (pick) => pick === id);
      const themePicks = s.themePicks && withoutPicks(s.themePicks, (pick) => pick === id);
      set({ ownColorThemes, colorTheme, themeFollow, themePicks });
      // The Theme row holds Remove, so a refusal is told there.
      saveAppearance(
        "theme",
        {
          ownColorThemes,
          colorTheme: colorTheme ?? undefined,
          themeFollow: themeFollow ?? undefined,
          themePicks: themePicks ?? undefined,
        },
        { kind: "theme", id },
      );
    },
    setWashStrength: (washStrength) => {
      set({ washStrength });
      document.documentElement.style.setProperty("--wash-strength", `${washStrength}%`);
      saveAppearance("washStrength", { washStrength });
    },
    // Off is the look an older build reads as the switch off (`crewLabelsOf`).
    setCrewLabels: (crewLabels) => {
      set({ crewLabels });
      saveAppearance("crewLabels", { crewLabels, showCrewModelNames: crewLabels !== "off" });
    },
    setDependencyArrows: (dependencyArrows) => {
      set({ dependencyArrows });
      saveAppearance("dependencyArrows", { dependencyArrows });
    },
    setQueuedRows: (queuedRows) => {
      set({ queuedRows });
      saveAppearance("queuedRows", { queuedRows });
    },
    toggleForkFeatureStar: (name) => {
      const before = get().starredForkFeatures;
      const starredForkFeatures = before.includes(name)
        ? before.filter((starred) => starred !== name)
        : [...before, name];
      set({ starredForkFeatures });
      saveAppearance("starredForkFeatures", { starredForkFeatures });
    },
    setCrewGrouping: (crewGrouping) => {
      set({ crewGrouping });
      saveAppearance("crewGrouping", { crewGrouping });
    },
    setProjectLabels: (projectLabels) => {
      set({ projectLabels });
      saveAppearance("projectLabels", { projectLabels });
    },
    // A switch to the list shows it, whatever was open in front of it,
    // the conversation included, sliding by the views' row order.
    setSettingsPlace: (settingsPlace) => {
      set({ settingsPlace });
      saveAppearance("settingsPlace", { settingsPlace });
    },
    setPanelSpacing: (panelSpacing) => {
      set({ panelSpacing });
      paintPanelSpacing(panelSpacing);
      saveAppearance("panelSpacing", { panelSpacing });
    },
    setCardView: (cardView) => {
      if (get().conversation) forgetConversationVisit();
      // A lone entry stays open in front of the list (`LIST_LEAST`).
      set((s) => ({
        cardView,
        listOpen: stackOf(s).length < LIST_LEAST,
        conversation: null,
        viewMove: moveTo(
          s,
          cardView === "list" && stackOf(s).length >= LIST_LEAST ? "list" : "stack",
          "slide",
        ),
      }));
      saveAppearance("cardView", { cardView });
    },
    setSideBySideViews: (sideBySideViews) => {
      set({ sideBySideViews });
      saveAppearance("sideBySideViews", { sideBySideViews });
    },
    setSide: (side, on) => {
      const key = side === "left" ? "leftSide" : "rightSide";
      set({ [key]: on });
      saveAppearance(key, { [key]: on });
    },
    setAmbientMusic: (ambientMusic) => {
      set({ ambientMusic });
      saveAppearance("ambientMusic", { ambientMusic });
    },
    setAmbientPlaysWhenAway: (ambientPlaysWhenAway) => {
      set({ ambientPlaysWhenAway });
      saveAppearance("ambientPlaysWhenAway", { ambientPlaysWhenAway });
    },
    setAmbientVolume: (ambientVolume) => {
      set({ ambientVolume });
      saveAppearance("ambientVolume", { ambientVolume });
    },
    setAmbientStyle: (ambientStyle) => {
      set({ ambientStyle });
      saveAppearance("ambientStyle", { ambientStyle });
    },
    removeAmbientOwnStyle: (id) => {
      const s = get();
      const ambientOwnStyles = s.ambientOwnStyles.filter((style) => style.id !== id);
      const ambientStyle = s.ambientStyle === id ? DEFAULT_AMBIENT_STYLE : s.ambientStyle;
      set({ ambientOwnStyles, ambientStyle });
      saveAppearance("ambientOwnStyles", { ambientOwnStyles, ambientStyle }, { kind: "style", id });
    },
    setUsageUnit: (usageUnit) => {
      set({ usageUnit });
      saveAppearance("usageUnit", { usageUnit });
    },
    setUsageWrapped: (usageWrapped) => {
      set({ usageWrapped });
      saveAppearance("usageWrapped", { usageWrapped });
    },
    markWrappedOpened: (usageWrappedOpened) => {
      if (get().usageWrappedOpened === usageWrappedOpened) return;
      set({ usageWrappedOpened });
      saveAppearance("usageWrappedOpened", { usageWrappedOpened });
    },
    // Following the computer is a look with no language: the core removes
    // the saved choice (src/core/storage/settingsStore.ts).
    setLanguage: (language) => {
      set({ language });
      saveAppearance("language", { language: language ?? undefined });
    },
    // A look with no fonts takes Infinitary's own: the core removes the row.
    setFont: (slot, family) => {
      const { [slot]: _was, ...others } = get().fonts;
      const fonts: FontChoices = family ? { ...others, [slot]: family } : others;
      set({ fonts });
      saveAppearance("fonts", { fonts: Object.keys(fonts).length > 0 ? fonts : undefined });
    },
  };
}
