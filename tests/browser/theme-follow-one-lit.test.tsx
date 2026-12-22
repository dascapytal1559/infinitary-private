import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

/** A design token as the page resolves it, read from a probe the tiles do not draw. */
function token(name: string): string {
  const probe = document.createElement("span");
  probe.style.color = `var(${name})`;
  document.body.append(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color;
}

const border = (value: string) =>
  getComputedStyle(document.querySelector(`[data-theme-tile="${value}"]`) as Element)
    .borderTopColor;

/**
 * The captain's yes on row 54 of Kun's design pass: while the window follows
 * the computer, only the tile being worn is lit in the accent, and the pick
 * waiting for the other mode is outlined in the neutral active line
 * (docs/themes.md, "Following the computer").
 */
test("only the worn pick's tile carries the accent", async () => {
  await openSize();
  const bridge = fakeBridge({
    ...freshHome(),
    "inf:settings:appearance:get": {
      theme: "light",
      themeFollow: { light: "light", dark: "dracula" },
    },
    "inf:settings:appearance:set": (look) => look,
    "inf:window:system-mode": { mode: "light" },
  });
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Appearance", exact: true }));
  await expect
    .element(page.getByRole("radiogroup", { name: "Dark theme", exact: true }))
    .toBeVisible();

  expect(border("light")).toBe(token("--accent"));
  expect(border("dracula")).toBe(token("--line-2"));
  expect(border("dracula")).not.toBe(token("--accent"));
  expect(border("dark")).toBe(token("--line-1"));
});
