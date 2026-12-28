import {
  BUILT_IN_THEME_IDS,
  BUILT_IN_THEMES,
  builtInTheme,
  shippedTokens,
  shownTheme,
  themeOf,
} from "@shared/colorThemes";
import { formatList } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import type { Theme } from "@shared/preferences";
import { LOOK_VALUES, type ThemeLook } from "@shared/themeLook";
import { type CSSProperties, useId, useState } from "react";
import { mainMessageRefusal } from "../app/composer";
import { useShellStore } from "../app/store";
import { Button } from "../design";

/** How many tiles fill one row of the widest Settings page. */
const ONE_ROW = 7;

type Tile = {
  value: string;
  label: string;
  base: Theme;
  tokens: Record<string, string>;
  corners?: string;
};

/** A corner of the small window, in the theme's own proportion whatever the window wears. */
const swatchCorner = (px: number, corners = "1") => `calc(${px}px * ${corners})`;

const LOOK_WORDS: Record<keyof ThemeLook, () => string> = {
  corners: m.settingsAppearanceThemeLookCorners,
  lines: m.settingsAppearanceThemeLookLines,
  glow: m.settingsAppearanceThemeLookGlow,
  quietText: m.settingsAppearanceThemeLookQuietText,
  scrollBar: m.settingsAppearanceThemeLookScrollBar,
};

/** The unseen radio a tile holds; the tile draws its focus (design/styles.css). */
const UNSEEN: CSSProperties = {
  position: "absolute",
  inset: 0,
  opacity: 0,
  margin: 0,
  cursor: "inherit",
  appearance: "none",
};

const NAME: CSSProperties = {
  fontFamily: "var(--font-ui)",
  fontWeight: 500,
  // A name is never cut short: a long one, or one at a larger Size, wraps.
  overflowWrap: "anywhere",
};

const GROUP_LABEL: CSSProperties = {
  gridColumn: "1 / -1",
  marginTop: "var(--space-2)",
  fontFamily: "var(--font-ui)",
  fontSize: "var(--text-xs)",
  fontWeight: 500,
  color: "var(--fg-3)",
};

/** A pick's group heading: its mark, its name and Now. */
const PICK_HEADING: CSSProperties = {
  ...GROUP_LABEL,
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "var(--space-1)",
  color: "var(--fg-2)",
};

/**
 * Filled and outlined in the accent is what the window wears; the pick waiting
 * for the other mode is outlined in the neutral active line, so one tile is lit
 * (design readme: one accent at a time within each thing being read).
 */
function tileStyle(state: "worn" | "picked" | null): CSSProperties {
  return {
    position: "relative",
    display: "flex",
    flexDirection: "column",
    gap: "var(--space-2)",
    padding: "var(--space-2)",
    borderRadius: "var(--radius-m)",
    border: `1px solid ${state === "worn" ? "var(--accent)" : state === "picked" ? "var(--line-2)" : "var(--line-1)"}`,
    background: state === "worn" ? "var(--accent-dim)" : "transparent",
    cursor: "pointer",
    minWidth: 0,
  };
}

/**
 * A small window in the tile's own colors, corners and lines, drawn whatever
 * the window wears: its background, a card with a line of text, and the calm, working and
 * person's colors (docs/themes.md).
 */
function Swatch({ tokens, corners }: Pick<Tile, "tokens" | "corners">) {
  const dot = (color: string | undefined): CSSProperties => ({
    width: 8,
    height: 8,
    borderRadius: "50%",
    background: color,
  });
  return (
    <span
      aria-hidden="true"
      style={{
        display: "flex",
        alignItems: "flex-end",
        height: 44,
        padding: 6,
        borderRadius: swatchCorner(6, corners),
        background: tokens["--bg-0"],
        border: `1px solid ${tokens["--line-1"]}`,
      }}
    >
      <span
        style={{
          flex: 1,
          display: "flex",
          alignItems: "center",
          gap: 4,
          padding: "5px 6px",
          borderRadius: swatchCorner(4, corners),
          background: tokens["--bg-2"],
        }}
      >
        <span
          style={{
            flex: 1,
            height: 3,
            borderRadius: swatchCorner(2, corners),
            background: tokens["--fg-1"],
          }}
        />
        <span style={dot(tokens["--accent"])} />
        <span style={dot(tokens["--hot"])} />
        <span style={dot(tokens["--captain"])} />
      </span>
    </span>
  );
}

/** A sun for the light pick and a moon for the dark one. */
function PickMark({ slot }: { slot: Theme }) {
  return (
    <svg
      data-theme-pick-mark={slot}
      aria-hidden="true"
      viewBox="0 0 16 16"
      width="12"
      height="12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ flexShrink: 0 }}
    >
      {slot === "light" ? (
        <>
          <circle cx="8" cy="8" r="3" />
          <path d="M8 1.5v1.8M8 12.7v1.8M1.5 8h1.8M12.7 8h1.8M3.4 3.4l1.3 1.3M11.3 11.3l1.3 1.3M3.4 12.6l1.3-1.3M11.3 4.7l1.3-1.3" />
        </>
      ) : (
        <path d="M13.2 9.6A5.6 5.6 0 0 1 6.4 2.8a5.6 5.6 0 1 0 6.8 6.8z" />
      )}
    </svg>
  );
}

/**
 * Describe your own (docs/themes.md, "Your own themes"): home, with the
 * message box starting the ask to the first mate and the caret after it,
 * for the person to describe the look. Nothing is sent from here. Refused,
 * as Go to the main message is, while the box is held.
 */
function describeOwnTheme(): void {
  const shell = useShellStore.getState();
  if (mainMessageRefusal(shell) !== null) return;
  shell.focusMainMessage();
  shell.beginDraft(m.settingsAppearanceThemeOwnDraft());
}

const pickName = (slot: Theme) =>
  slot === "light" ? m.settingsAppearanceThemeLightPick() : m.settingsAppearanceThemeDarkPick();

/**
 * The Theme row's choices as one group of tiles: Dark, Light, each built-in
 * theme under its maker's name, then the person's own under Yours, each
 * under the name they gave it. They are native radios of one name, so the
 * arrow keys move the pick and every pick applies at once. Below them,
 * Remove takes away the own theme chosen, and Describe your own starts the
 * ask to the first mate. `picksOnly`, as on the phone layout, shows every tile
 * and leaves those buttons out.
 *
 * While the window follows the computer (docs/themes.md, "Following the
 * computer"), there are two picks: a Light theme group, a Dark theme group,
 * then Yours. A tile sets the pick of its own base, so each pick's tiles,
 * wherever they sit, share a radio name of their own.
 */
export function ThemeTiles({
  mode = null,
  picksOnly = false,
}: {
  mode?: Theme | null;
  picksOnly?: boolean;
}) {
  const theme = useShellStore((s) => s.theme);
  const colorTheme = useShellStore((s) => s.colorTheme);
  const follow = useShellStore((s) => s.themeFollow);
  const own = useShellStore((s) => s.ownColorThemes);
  const setTheme = useShellStore((s) => s.setTheme);
  const setColorTheme = useShellStore((s) => s.setColorTheme);
  const setThemePick = useShellStore((s) => s.setThemePick);
  const removeOwn = useShellStore((s) => s.removeOwnColorTheme);
  const idPrefix = useId();
  const ownTiles: Tile[] = own.flatMap((saved) => {
    const worked = themeOf(saved.id, own);
    if (!worked) return [];
    const { "--corners": corners } = worked.look;
    return [
      {
        value: saved.id,
        label: saved.name,
        base: worked.base,
        tokens: { ...worked.tokens, ...worked.look },
        ...(corners === undefined ? {} : { corners }),
      },
    ];
  });
  const plain = (base: Theme): Tile => ({
    value: base,
    label: base === "dark" ? m.settingsAppearanceThemeDark() : m.settingsAppearanceThemeLight(),
    base,
    tokens: shippedTokens(base),
  });
  const builtIns: Tile[] = [
    plain("dark"),
    plain("light"),
    ...BUILT_IN_THEME_IDS.map((id) => ({
      value: id,
      label: BUILT_IN_THEMES[id].name,
      base: builtInTheme(id).base,
      tokens: builtInTheme(id).tokens,
    })),
  ];
  /** A pick as it is drawn: a name this build lacks shows the pick's plain base. */
  const picked = (slot: Theme): Tile =>
    [...builtIns, ...ownTiles].find((tile) => tile.value === follow?.[slot]) ?? plain(slot);
  const value = shownTheme(colorTheme, theme, own) ?? theme;
  const ownChosen = own.find((saved) => saved.id === value);
  const look = ownChosen?.look;
  const sets = look ? LOOK_VALUES.filter((value) => look[value] !== undefined) : [];
  /** The pick the window wears: the computer's mode's, or the worn base until it is heard. */
  const wornSlot = mode ?? theme;

  const tileId = (tile: Tile) => `${idPrefix}-${tile.value}`;
  // Following draws both pick groups whole; the cap is the single group's.
  const [all, setAll] = useState(false);
  // One row at the page's full width: Dark, Light, the worn theme, then the maker's order.
  const capped = !all && !picksOnly;
  const worn = builtIns.findIndex((tile) => tile.value === value);
  const shown = capped
    ? builtIns.filter((_, index) => index < ONE_ROW - (worn >= ONE_ROW ? 1 : 0) || index === worn)
    : builtIns;
  const tile = (tile: Tile) => {
    const marks = follow
      ? (["light", "dark"] as const).filter((slot) => picked(slot).value === tile.value)
      : [];
    const checked = follow ? picked(tile.base).value === tile.value : tile.value === value;
    const state = follow
      ? marks.includes(wornSlot)
        ? "worn"
        : marks.length > 0
          ? "picked"
          : null
      : checked
        ? "worn"
        : null;
    const named = { name: tile.label };
    const markedName =
      marks.length === 2
        ? m.settingsAppearanceThemeBothPicks(named)
        : marks[0] === "light"
          ? m.settingsAppearanceThemeIsLightPick(named)
          : marks[0] === "dark"
            ? m.settingsAppearanceThemeIsDarkPick(named)
            : undefined;
    return (
      <label key={tile.value} data-theme-tile={tile.value} style={tileStyle(state)}>
        <input
          id={tileId(tile)}
          type="radio"
          name={follow ? `appearance-theme-${tile.base}` : "appearance-theme"}
          value={tile.value}
          checked={checked}
          aria-label={markedName}
          onChange={() => {
            if (follow) setThemePick(tile.base, tile.value, mode);
            else if (tile.value === "dark" || tile.value === "light") setTheme(tile.value);
            else setColorTheme(tile.value);
          }}
          style={UNSEEN}
        />
        <Swatch tokens={tile.tokens} corners={tile.corners} />
        <span
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "var(--space-1)",
          }}
        >
          <span
            style={{
              ...NAME,
              fontSize: "var(--text-xs)",
              color: state ? "var(--fg-1)" : "var(--fg-2)",
              minWidth: 0,
            }}
          >
            {tile.label}
          </span>
          {marks.length > 0 && (
            <span style={{ display: "inline-flex", gap: 3, color: "var(--fg-3)" }}>
              {marks.map((slot) => (
                <PickMark key={slot} slot={slot} />
              ))}
            </span>
          )}
        </span>
      </label>
    );
  };
  const group = (slot: Theme) => {
    // Its own themes sit under Yours, so the group owns them from there.
    const theirs = ownTiles.filter((one) => one.base === slot).map(tileId);
    return (
      <div
        key={slot}
        role="radiogroup"
        aria-label={pickName(slot)}
        aria-owns={theirs.length > 0 ? theirs.join(" ") : undefined}
        style={{ display: "contents" }}
      >
        <span data-theme-group={slot} style={PICK_HEADING}>
          <PickMark slot={slot} />
          {pickName(slot)}{" "}
          {mode === slot && (
            <span
              data-theme-now=""
              style={{
                fontFamily: "var(--font-mono)",
                fontSize: 11,
                lineHeight: 1.2,
                padding: "1px 6px",
                borderRadius: "var(--radius-pill)",
                color: "var(--accent)",
                border: "1px solid var(--accent)",
              }}
            >
              {m.settingsAppearanceThemeNow()}
            </span>
          )}
        </span>
        {builtIns.filter((one) => one.base === slot).map(tile)}
      </div>
    );
  };
  return (
    <>
      <div
        // Following, each pick's group inside is the radio group.
        {...(follow ? {} : { role: "radiogroup", "aria-label": m.settingsAppearanceTheme() })}
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(124px, 1fr))",
          gap: "var(--space-2)",
          marginTop: "var(--space-3)",
        }}
      >
        {follow ? (["light", "dark"] as const).map(group) : shown.map(tile)}
        {ownTiles.length > 0 && (
          <span data-theme-yours="" style={GROUP_LABEL}>
            {m.settingsAppearanceThemeYours()}
          </span>
        )}
        {ownTiles.length > 0 && (
          <span
            data-theme-yours-note=""
            style={{
              gridColumn: "1 / -1",
              fontFamily: "var(--font-ui)",
              fontSize: "var(--text-xs)",
              color: "var(--fg-3)",
            }}
          >
            {m.settingsAppearanceThemeYoursNote()}
          </span>
        )}
        {ownTiles.map(tile)}
        {sets.length > 0 && (
          <span
            data-theme-look=""
            style={{
              gridColumn: "1 / -1",
              fontFamily: "var(--font-ui)",
              fontSize: "var(--text-xs)",
              color: "var(--fg-2)",
            }}
          >
            {m.settingsAppearanceThemeLook({
              values: formatList(sets.map((value) => LOOK_WORDS[value]())),
            })}
          </span>
        )}
      </div>
      {!picksOnly && (
        <div style={{ display: "flex", gap: "var(--space-2)", marginTop: "var(--space-3)" }}>
          {ownChosen && (
            <span data-theme-own-remove="">
              <Button
                variant="secondary"
                aria-description={m.settingsAppearanceThemeOwnRemoveNamed({ name: ownChosen.name })}
                onClick={() => removeOwn(ownChosen.id)}
              >
                {m.settingsAppearanceThemeOwnRemove()}
              </Button>
            </span>
          )}
          {!follow && (
            <Button
              variant="secondary"
              aria-expanded={all}
              data-theme-all=""
              onClick={() => setAll(!all)}
            >
              {all
                ? m.settingsAppearanceThemeFewer()
                : m.settingsAppearanceThemeAll({ count: builtIns.length })}
            </Button>
          )}
          <span data-theme-own-describe="">
            <Button variant="secondary" onClick={describeOwnTheme}>
              {m.settingsAppearanceThemeOwnDescribe()}
            </Button>
          </span>
        </div>
      )}
    </>
  );
}
