import { FORK_STARS, forkFeatureList, listedForkFeatures } from "@shared/forkFeatures";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openWindow } from "./window";

/**
 * INF-589's design pass, row 42: "A star set on one Mac shows on the other Mac
 * and the phone." A star's answer waits until the first mate's computer has
 * saved it to disk, while a read answers at once, so a star set elsewhere in
 * that wait is read before this window's own answer arrives.
 *
 * Layer: the real window, since the answers' order is the window's own.
 * Data: this repository's FORK.md.
 */
test("a star set elsewhere while this window's own star is being saved stays shown", async () => {
  const [, mine, theirs] = listedForkFeatures().map(({ name }) => name);
  let stars: string[] = [];
  let saved: () => void = () => {};
  const bridge = fakeBridge({
    ...freshHome(),
    "inf:fork:features": () => forkFeatureList(undefined, stars),
    "inf:fork:star": (name, starred) => {
      stars = [...stars.filter((one) => one !== name), ...(starred ? [name] : [])];
      const answer = forkFeatureList(undefined, stars);
      return new Promise((resolve) => {
        saved = () => resolve(answer);
      });
    },
  });
  await page.viewport(1200, 800);
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(
    page.getByRole("tablist", { name: "Settings sections" }).getByRole("tab", {
      name: "Features",
      exact: true,
    }),
  );
  const starredRow = (name: string | undefined) =>
    [...document.querySelectorAll("[data-list-group] [data-list-row]")]
      .find((row) => row.querySelector("[data-list-name]")?.textContent === name)
      ?.querySelector("[data-list-end]") != null;

  await userEvent.click(page.getByRole("button", { name: mine, exact: true }));
  await userEvent.click(page.getByRole("button", { name: `Star ${mine}`, exact: true }));
  await expect.poll(() => starredRow(mine)).toBe(true);

  // Another window stars a second feature before this window's star is on disk.
  stars = [...stars, theirs as string];
  bridge.push("inf:plugins:db", FORK_STARS);
  await expect.poll(() => starredRow(theirs)).toBe(true);

  saved();
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(starredRow(theirs)).toBe(true);
  expect(starredRow(mine)).toBe(true);
});
