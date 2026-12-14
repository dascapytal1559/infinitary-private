import {
  BUILT_IN_THEME_IDS,
  BUILT_IN_THEMES,
  builtInTheme,
  shippedTokens,
  shownTheme,
  themeOf,
} from "@shared/colorThemes";
import * as m from "@shared/i18n/messages.generated";
import type { Theme } from "@shared/preferences";
import { type CSSProperties, useEffect, useState } from "react";
import { mainMessageRefusal } from "../app/composer";
import { useShellStore } from "../app/store";
import { Button } from "../design";

type Tile = { value: string; label: string; base: Theme; tokens: Record<string, string> };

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

function tileStyle(checked: boolean): CSSProperties {
  return {
    position: "relative",
    display: "flex",
    flexDirection: "column",
    gap: "var(--space-2)",
    padding: "var(--space-2)",
    borderRadius: "var(--radius-m)",
    border: `1px solid ${checked ? "var(--accent)" : "var(--line-1)"}`,
    background: checked ? "var(--accent-dim)" : "transparent",
    cursor: "pointer",
    minWidth: 0,
  };
}

/**
 * A small window in the tile's own colors, drawn whatever the window wears:
 * its background, a card with a line of text, and the calm, working and
 * person's colors (docs/themes.md).
 */
function Swatch({ tokens }: { tokens: Record<string, string> }) {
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
        borderRadius: "var(--radius-s)",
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
          borderRadius: 4,
          background: tokens["--bg-2"],
        }}
      >
        <span style={{ flex: 1, height: 3, borderRadius: 2, background: tokens["--fg-1"] }} />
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

/** The light and dark picks, one of which the tiles below set: a radio group of its own. */
function PickSlots({
  tiles,
  editing,
  worn,
  onEdit,
}: {
  tiles: Record<Theme, Tile>;
  editing: Theme;
  /** The pick the window wears, the one for the computer's mode; null until heard. */
  worn: Theme | null;
  onEdit: (slot: Theme) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={m.settingsAppearanceThemeSlots()}
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
        gap: "var(--space-2)",
        marginTop: "var(--space-3)",
      }}
    >
      {(["light", "dark"] as const).map((slot) => {
        const checked = slot === editing;
        return (
          <label
            key={slot}
            data-theme-slot={slot}
            style={{ ...tileStyle(checked), flexDirection: "row", alignItems: "center" }}
          >
            <input
              type="radio"
              name="appearance-theme-slot"
              value={slot}
              checked={checked}
              onChange={() => onEdit(slot)}
              style={UNSEEN}
            />
            <span style={{ width: 76, flexShrink: 0 }}>
              <Swatch tokens={tiles[slot].tokens} />
            </span>
            <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
              <span
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: "var(--space-1)",
                  fontFamily: "var(--font-ui)",
                  fontSize: "var(--text-xs)",
                  color: "var(--fg-3)",
                }}
              >
                <PickMark slot={slot} />
                {slot === "light"
                  ? m.settingsAppearanceThemeLightPick()
                  : m.settingsAppearanceThemeDarkPick()}{" "}
                {worn === slot && (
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
              </span>{" "}
              <span style={{ ...NAME, fontSize: "var(--text-sm)", color: "var(--fg-1)" }}>
                {tiles[slot].label}
              </span>
            </span>
          </label>
        );
      })}
    </div>
  );
}

/**
 * The Theme row's choices as one group of tiles: Dark, Light, each built-in
 * theme under its maker's name, then the person's own under Yours, each
 * under the name they gave it. They are native radios of one name, so the
 * arrow keys move the pick and every pick applies at once. Below them,
 * Remove takes away the own theme chosen, and Describe your own starts the
 * ask to the first mate.
 *
 * While the window follows the computer (docs/themes.md, "Following the
 * computer"), the tiles set one of two picks, chosen above them: the pick's
 * own base first, then the other, then Yours, each picked tile marked.
 */
export function ThemeTiles({ mode }: { mode: Theme | null }) {
  const theme = useShellStore((s) => s.theme);
  const colorTheme = useShellStore((s) => s.colorTheme);
  const follow = useShellStore((s) => s.themeFollow);
  const own = useShellStore((s) => s.ownColorThemes);
  const setTheme = useShellStore((s) => s.setTheme);
  const setColorTheme = useShellStore((s) => s.setColorTheme);
  const setThemePick = useShellStore((s) => s.setThemePick);
  const removeOwn = useShellStore((s) => s.removeOwnColorTheme);
  // The pick being set, when the person chose one; else the one worn.
  const [chosenSlot, setChosenSlot] = useState<Theme | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a switch of mode moves the tiles to the pick now worn.
  useEffect(() => setChosenSlot(null), [mode]);
  const editing = chosenSlot ?? mode ?? theme;

  const ownTiles: Tile[] = own.flatMap((saved) => {
    const worked = themeOf(saved.id, own);
    return worked
      ? [{ value: saved.id, label: saved.name, base: worked.base, tokens: worked.tokens }]
      : [];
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
  const value = follow ? picked(editing).value : (shownTheme(colorTheme, theme, own) ?? theme);
  const ownChosen = own.find((saved) => saved.id === value);

  const choose = (next: string) => {
    if (follow) setThemePick(editing, next, mode);
    else if (next === "dark" || next === "light") setTheme(next);
    else setColorTheme(next);
  };
  const tile = (tile: Tile) => {
    const checked = tile.value === value;
    const marks = follow
      ? (["light", "dark"] as const).filter((slot) => picked(slot).value === tile.value)
      : [];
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
      <label key={tile.value} data-theme-tile={tile.value} style={tileStyle(checked)}>
        <input
          type="radio"
          name="appearance-theme"
          value={tile.value}
          checked={checked}
          aria-label={markedName}
          onChange={() => {
            if (!checked) choose(tile.value);
          }}
          style={UNSEEN}
        />
        <Swatch tokens={tile.tokens} />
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
              color: checked ? "var(--fg-1)" : "var(--fg-2)",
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
  const group = (base: Theme) => [
    <span key={`group-${base}`} data-theme-group={base} style={GROUP_LABEL}>
      {base === "light"
        ? m.settingsAppearanceThemeLightGroup()
        : m.settingsAppearanceThemeDarkGroup()}
    </span>,
    ...builtIns.filter((one) => one.base === base).map(tile),
  ];
  return (
    <>
      {follow && (
        <PickSlots
          tiles={{ light: picked("light"), dark: picked("dark") }}
          editing={editing}
          worn={mode}
          onEdit={setChosenSlot}
        />
      )}
      <div
        role="radiogroup"
        aria-label={
          !follow
            ? m.settingsAppearanceTheme()
            : editing === "light"
              ? m.settingsAppearanceThemeLightPick()
              : m.settingsAppearanceThemeDarkPick()
        }
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(124px, 1fr))",
          gap: "var(--space-2)",
          marginTop: "var(--space-3)",
        }}
      >
        {follow
          ? [...group(editing), ...group(editing === "light" ? "dark" : "light")]
          : builtIns.map(tile)}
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
      </div>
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
        <span data-theme-own-describe="">
          <Button variant="secondary" onClick={describeOwnTheme}>
            {m.settingsAppearanceThemeOwnDescribe()}
          </Button>
        </span>
      </div>
    </>
  );
}
