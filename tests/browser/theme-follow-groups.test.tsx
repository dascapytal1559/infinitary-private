import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * The approved theme section plan: while the window follows the computer,
 * "a press on a tile sets the pick of its kind (an own theme's base)", in a
 * Light theme group and a Dark theme group (docs/themes.md, "Following the
 * computer").
 */
const DAYBOOK = {
  id: "own-daybook",
  name: "Daybook",
  colors: {
    background: "#fcfcfc",
    text: "#27272a",
    accent: "#1b4ed8",
    hot: "#d68100",
    danger: "#d92d20",
    captain: "#7a4fd6",
  },
};

test("a press in a group sets that pick", async () => {
  await openSize();
  const home = freshHome();
  const bridge = fakeBridge({
    ...home,
    "inf:settings:appearance:get": {
      theme: "light",
      themeFollow: { light: "light", dark: "dark" },
      ownColorThemes: [DAYBOOK],
    },
    "inf:settings:appearance:set": (look) => look,
    "inf:window:system-mode": { mode: "light" },
  });
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Appearance", exact: true }));
  const saved = () => bridge.requests("inf:settings:appearance:set").at(-1)?.[0];

  // The other mode's group: its pick changes and the window keeps what it wears.
  const darkGroup = page.getByRole("radiogroup", { name: "Dark theme", exact: true });
  await userEvent.click(darkGroup.getByRole("radio", { name: "Dracula", exact: true }));
  await expect.poll(() => saved()?.themeFollow).toEqual({ light: "light", dark: "dracula" });
  expect(saved()?.theme).toBe("light");

  // An own theme sits under Yours and sets the pick its base names, which is worn now.
  await userEvent.click(page.getByRole("radio", { name: "Daybook", exact: true }));
  await expect.poll(() => saved()?.themeFollow).toEqual({ light: "own-daybook", dark: "dracula" });
  expect(saved()?.colorTheme).toBe("own-daybook");
});
