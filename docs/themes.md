# Color themes

A color theme recolors the computer's window: its surfaces, words and marks, every open card and panel, the first mate, the crew ring and the voice waveform.
Settings → Appearance → Theme offers Dark, Light and the built-in themes as one group of tiles, each a small window in its own colors; the arrow keys move the pick, and a pick applies at once.
Theme is the tab's first row and shows one row of seven tiles, the worn theme always among them; Show all themes opens the rest in place (`src/renderer/src/settings/ThemeTiles.tsx`).
The first mate's `theme` line takes the same choices (`src/shared/themeActions.ts`).

## Following the computer

Settings → Appearance → Theme holds the System Light/Dark switch, above the tiles.
Off, the window wears the one theme chosen under Theme.
On, it wears a light theme pick while the computer is in Light and a dark theme pick while it is in Dark.
Under the switch, a Light theme group and then a Dark theme group, in that order whatever the computer's mode, then Yours.
A press on a tile sets the pick of the tile's own base, so an own theme under Yours sets the pick its base names.
Each pick's tiles, Yours included, are one radio group, so the arrow keys move within a pick.
Each group's heading carries a sun or a moon, and Now marks the pick being worn.
The worn pick's tile is filled and outlined with the accent, the other pick's is outlined in the neutral active line (`--line-2`), so one tile is lit, and both carry their sun or moon.
The first mate can still put a theme of either base in either pick, the same one in both included; such a pick is worn and marked until a press replaces it.

Turning it off keeps what is worn and keeps both picks.
Turning it on brings both picks back and wears the one for the computer's mode.
With none kept, as on the first turn-on, the theme worn goes in its base's pick, and the other pick is plain Dark or Light.
A removed own theme, or a name this build lacks, wears the pick's plain Light or Dark.
New installs start on Dark with it off.

The picks are the look's optional `themeFollow`, kept in the `theme-follow` settings row; its presence means on.
While it is off, the look carries them as `themePicks` instead, from the `theme-picks` settings row, which every save of the live picks writes too.
The theme worn stays in `theme` and `colorTheme`, so frames, panel pictures, the crew ring and `nativeTheme` need nothing new (`src/shared/themeFollow.ts`).
The window's main process reads the computer's mode and, when the mode or the look changes, saves the matching pick as the theme worn, without an Activity line (`src/main/followSystemMode.ts`, `src/main/systemMode.ts`).
A computer that controls another follows its own mode.
The window's own `prefers-color-scheme` answers with the theme the app pins, so each system is asked directly:

| System | What is read | Gap |
| --- | --- | --- |
| Mac | The `AppleInterfaceStyle` default and its change notification, Auto included | None known |
| Windows | The mode of Windows's own surfaces | A Custom mode that sets apps and Windows apart follows Windows's |
| Linux | `nativeTheme`, with its pin lifted while following | A desktop that tells Chromium no mode stays in Light |

The first mate's `theme` line takes `follow`, `light` and `dark`; a `theme` asked for while following goes in the pick of its base.
The phone apps keep the same switch for their own device, with its own picks ("On the phone").

## A theme is six colors

Each built-in theme is six colors in `BUILT_IN_THEMES` (`src/shared/colorThemes.ts`), each a value its published source theme uses:

| Color | Its job |
| --- | --- |
| `background` | The window's own color; every surface steps from it in its hue. |
| `text` | Words. |
| `accent` | Calm: done, links, the first mate's light. |
| `hot` | Working and attention. |
| `danger` | Errors. |
| `captain` | The person's own activity. |

A theme keeps its maker's name in every language, since the captain chose makers' names for all.
NOTICE credits each source theme with its MIT copyright and permission notice.

The built-in themes are Rosé Pine, Rosé Pine Moon, Rosé Pine Dawn, Catppuccin Latte, Catppuccin Frappé, Catppuccin Macchiato, Catppuccin Mocha, One Dark, One Light, Dracula, Night Owl, Night Owl Light and Tokyo Night, in that order.

## Your own themes

A person makes a theme of their own by asking the first mate in plain words, such as "an old green terminal".
A look asked for with no project or screen named or under way is the app's own,
even when a listed project draws cards or pages of its own;
one that follows up a crewmate's work on a screen goes to that crewmate (the core's line on personalization,
`src/core/pi/piResources.ts`).
The first mate's `own-theme` line (`src/shared/themeActions.ts`) saves it under its name with `save` and takes it away with `remove`; the format and its check are `src/shared/ownColorThemes.ts`.

- **The format.**
  A save is a `name`, an optional `like`, Dark, Light or a built-in theme's id to start from, `colors`: any of the six as `#rrggbb`, and an optional `look` ("A theme's look" below).
  `background` and `accent` are needed unless `like` gives them.
  A color left out comes from `like`; with no `like`, `text` is worked out from the background's hue and the rest are Dark's or Light's own, by the background's base.
- **The check.**
  The six colors and the look are worked out as a built-in theme's are (below), and a theme with any fault is refused in words that name it and what the app would also move, with nothing saved.
  What the app moves to reach a floor is not a fault: the line's answer names each move.
- **The name.**
  A theme saves under `own-<words>`, worked out from its name as an ambient style's is, so asking again under the same name changes that theme.
  The `theme` line wears a saved theme by its id.
- **Removing.**
  `remove` takes a name or id; every computer wearing the removed theme wears its base.
- **Saving wears nothing.**
  `own-theme` is the first mate's own setting and saves only; the `theme` line, a window setting, wears a saved theme on the computer named.

The saved themes are one list with the person's own styles, kept by the first mate's computer in its `own-color-themes` row and shown by every window (`docs/view.md`, "Your own styles and themes").
Each computer wears its own pick of them.
Settings → Appearance → Theme shows the saved themes under Yours, after the built-in ones, in the same group of tiles, with a line saying they are on every computer and that removing one takes it off all of them.
Remove under them takes away the theme worn, on every computer, and Describe your own puts the start of an ask in the message box.
`app_state`'s `theme.own-theme` read answers one saved theme whole from that one list.

## A theme's look

A person's own theme may also set how the app is drawn, as up to five values in its `look` (`themeLookSchema`, `src/shared/themeLook.ts`).
Each value left out keeps what the app draws without it, so a theme of colors alone, a built-in theme, Dark and Light draw as they always have.

| Value | What it takes | What it moves |
| --- | --- | --- |
| `corners` | 0 to 24 px at a card; 16 is usual | Every corner in proportion; pills go square with them, and stay pills from 16 up. |
| `lines` | 0 to 100; 40 is usual | Borders, dividers and a card's light top edge, from none to 0.75 alpha; above 40 they turn from the background's tint to the text color. |
| `glow` | 0 to 100, the usual | The light around the focused message box and the first mate's halo. |
| `quietText` | `#rrggbb`, or `text` for as bright as text | `--fg-2`: card paragraphs and other secondary words. |
| `scrollBar` | `width`, 2 to 12 px, and `color` | The bar, on computers whose system shows scroll bars; one that hides them until a scroll keeps its own. |

- **Floors.**
  Whatever is asked, quiet text reads at least 4.5:1, and the bar, at rest and under the pointer, at least 3:1, on each of the four surfaces.
  A look that sets lines or lowers the glow takes away what shows a field, so field outlines and the focus ring are then drawn in the text color, faded no further than 3:1.
  Quiet text and the bar are moved in lightness only, and every move is named in `moved`, which the first mate passes on.
- **What it never moves.**
  Status dots keep their shapes, and radio buttons and switch thumbs stay round.
  Spacing, the lines between panels, background pictures and style sheets are not part of a theme.
- **How it draws.**
  Each value is a custom property of its own (`LOOK_INPUTS`), which the token sheets read with today's value as the fallback, such as `calc(16px * var(--corners, 1))`.
  A theme's rule clears every one of them before it sets its own, so no look outlasts the theme that set it.
  A new corner uses a `--radius-*` token, and a new field's outline `var(--field-line, var(--line-1))`, so a look reaches it.
  So does anything a person sees by its line alone, such as an empty checkbox or the unfilled part of a bar, and a focus outline uses `var(--focus-line, var(--line-2))`.
- **In Settings.**
  A tile under Yours draws its theme's corners and lines, and one line under the worn theme names each value it sets.

## Working out the tokens

`workOutTheme` turns the six colors into every color token `colors.css` declares (`COLOR_TOKENS`, `src/shared/designTokens.ts`), in OKLab and OKLCH:

- **The base.**
  A background lighter than 0.6 OKLab lightness sits on Light, and any other on Dark.
  The base is the theme's `data-theme`, so everything that asks Dark or Light, such as a picture pair or the window material, keeps asking it.
- **Surfaces.**
  `--bg-1` to `--bg-3` step from the background as Dark and Light step, in the background's hue, and a near-black window still gets cards a person can tell from it.
- **Floors.**
  Each color is moved in lightness only,
  never hue,
  until it reaches its floor (`FLOORS`):
  text 7:1,
  quiet text 4.5:1 and faint text 3:1 on the surface they read worst on,
  and `--accent`,
  `--hot`,
  `--danger`,
  `--captain`,
  `--idle` and `--slot-low` 3:1 on a card's `--bg-2`.
  What moved is listed in `moved`, except `--idle` and `--slot-low`, which are no colors the person gave.
  Dark and Light hold `--idle` and `--slot-low` to the same floor by the values they keep in `colors.css`.
- **Distances.**
  `--accent` and `--hot`, and `--accent` and `--danger`, stay at least 0.12 apart in OKLab, and `--hot` and `--danger` at least 0.06 (`APART`), so a working crewmate never looks idle and an error never looks like a link.
  A theme that misses one lists it in `faults`, and a built-in theme has none.
  `APART` also holds `--accent` at least 0.077 from `--fg-2` and 0.0869 from `--fg-3`, the nearest any look the app ships comes, since a status mark is told by accent against grey.
  Only the tests read those two, over Dark, Light and the built-in themes: a person's own theme may take its words from its accent, so missing them is no fault.
- **Words on the accent.**
  `--on-accent` is the color of words on an accent-filled control, such as a primary button or an on switch: a dark theme's own background when it reads best, else white or Dark's void, at least 4.5:1.
  `--accent-hover` is that control's fill under the pointer: `--accent-strong`, moved in lightness away from the words until they read at least 4.5:1 on it too, wherever they do on `--accent`.
  Dark and Light keep their own `--on-accent` and `--accent-hover` in `colors.css`.
- **The wash.**
  `--material-tint` is the theme's background, so the Mac's wash shows it at the strength the person chose.

`src/shared/colorThemes.test.ts` holds each built-in theme to typed values and to every floor and distance, and Dark and Light to the two greys',
and `src/shared/colorThemes.property.test.ts` holds the hover fill's and the two greys' floors over seeded themes of any six colors and the look's floors over seeded looks on them.

## Where the choice lives

The look's optional `colorTheme` holds the chosen theme, and `theme` keeps its base.
`SettingsStore` keeps it in a row of its own, `color-theme`, with the base it was chosen on, and never in the `appearance` row.
Picking Dark or Light is a look with no color theme, which removes the row.
The look's optional `ownColorThemes` holds the saved own themes, each as its six colors were asked, and `SettingsStore` keeps them in a row of their own, `own-color-themes`, which an empty list removes.
A joined view keeps them in its own `own-color-themes.json`.
Their looks are kept apart,
by theme id,
in the `own-theme-looks` row and a joined view's `own-theme-looks.json`,
since an older build reads the themes strictly:
it draws their colors,
and the looks come back with a build that knows them.
An older build writes only the `appearance` row, so when the saved base no longer matches it, the base wins and the window shows plain Dark or Light.
A theme name this build does not know stays saved and shows the base (`shownTheme`).

A view that does not list the `color-theme` contract change is never sent the field,
and one that does not list `own-color-themes` is never sent `ownColorThemes` (`viewHello.ts`),
nor one that does not list `theme-looks` a theme's look,
so it never saves a look it cannot read back.
A view keeps its own look, color theme included.

## Drawing it

The window lays the theme with one rule in a sheet of its own, `<style id="inf-color-theme">`, kept last in the head, and marks the body `data-color-theme` (`src/renderer/src/app/colorTheme.ts`).
Dark and Light lay nothing: they are the color sheets themselves.
The sheet's `data-base` names the base its rule is for, so a picture of a placed panel copies the window's own rule when its base matches, an own theme included, and otherwise works out the theme's rule for the picture's base (`src/main/host/panelCaptureDocument.ts`).

A frame gets the same rule two ways:

- At its birth, its stylesheet ends with `frameThemeRule`, so a card opened later is drawn in the theme from its first paint.
- On every later change, the bridge's `theme` message carries the rule as `colors`, so an open card or panel follows without being built again.

A frame drawn in the other base, such as a hero picture of a Light window while the window wears a dark theme, takes that base's own tokens.
Canvas drawings that read colors once, the first mate and the crew ring, read them again whenever the base or the theme changes (`useThemeColorsDrawn`), and picture marks follow `data-color-theme` as they follow `data-theme`.

## On the phone

The iPhone and iPad app offers the built-in themes in its own Theme, beside Dark and Light, and each device keeps its own pick (`docs/ios.md`, "Settings").
Its Device choice is the computer's System Light/Dark switch, on from the start: the device wears its light pick while it is in Light and its dark pick while it is in Dark, the tiles show a Light theme group and a Dark theme group as the computer's do, and both picks stay while the switch is off (`PhoneThemePicks`); the Android app keeps the same.
`scripts/generate-phone-theme.ts` runs `workOutTheme` on each built-in theme and writes its palette into `PhoneTheme.generated.swift`,
with each theme's name and base in InfinitaryKit's `PhoneColorThemes.generated.swift`;
every phone build writes both.
Every `PhoneTheme` color resolves from the window's traits: the chosen theme's palette when its base matches the window's style, else Dark's or Light's, as `shownTheme` does.
The window carries the pick twice, as its interface style (the base) and as a trait of its own (`PhoneColorThemeTrait`), which is bridged into SwiftUI's environment, so SwiftUI's own views redraw when the pick moves between two themes on one base.
Words on an accent-filled control use the theme's `onAccent`, at least 4.5:1.
Cards and panels are still told dark or light, the theme's base, and get `frameThemeRule` at birth and on every change, as on the computer (`cardHost.ts`, `panelHost.ts`).
The trusted page around each frame takes the same base as its color scheme (`pageScheme.ts`):
an engine backs a frame whose color scheme differs from its page's with an opaque color of its own,
which on Android laid a gray block over the card in every dark theme.
The crew's palette cache, the media viewer's page background and the scene's colors follow the pick.
Device, Dark, Light and the launch screen keep their colors.

The person's own themes reach the phone worked out: `inf:settings:own-themes:get` answers each saved theme's id, name, base and every token `workOutTheme` gives, `--on-accent` included (`workedOwnThemes`, contract change `own-themes-worked`), so the phone holds none of the math.
The phone reads it when the computer comes in reach and on each `inf:shell:preferences` push, keeps the last list in its own defaults by the computer's pin (`PhoneOwnThemes`, written only by `PhoneAppearance`), and lists every kept computer's lists together under Yours, after the built-in themes, in the same group of tiles.
A home that lists no `own-themes-worked` is never asked, and the phone keeps the list it last had from it; a forgotten computer's list goes with it.
An own theme's palette is built once from its tokens (`PhoneOwnPalettes`),
and the window's color theme trait carries the theme's id with a fingerprint of its tokens and look,
so a theme saved again under its name is a new trait value and every view resolves its colors again.
A theme's look comes beside its tokens as properties of its own,
`look` (contract change `theme-looks`):
cards and panels wear it,
and the app's own tabs,
rows and sheets keep their shapes and take the colors alone.
Cards and panels get the tokens with the look over them (`frameTokens`) in place of an id, and `phoneThemeRule` (`CardRuntime/themeRule.ts`) writes them with `themeRule`.
A pick no kept computer lists any longer, as when the computer that sent it removes it or is forgotten, goes back to its base, Dark or Light, as the computer's own window keeps its base; showing another computer keeps it.

## What stays

A color theme with no look leaves corners, lines, glow and the scroll bar as they are.
Every color theme leaves `data-theme`, the picture pairs, the window material, the wash strength, shadows, fonts and a card's hand-written colors as they are.
