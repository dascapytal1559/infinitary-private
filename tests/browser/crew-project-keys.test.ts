import { expect, test } from "vitest";
import { commands } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { openSize, openWindow } from "./window";

// INF-274, the captain's ask: "Can we show project icon with three letters?
// Or four, depending on Infinitari's own code name for the project."

const projects = [
  { name: "zdata-ops", key: "ZDO" },
  { name: "wolframe", key: "WOLF" },
  { name: "wide-web", key: "WWWW" },
  { name: "baby-project", key: "BAP", icon: true },
];

const sun = (name: string) => {
  const found = document.querySelector<HTMLElement>(`[data-project-sun][aria-label="${name}"]`);
  const tile = found?.querySelector<HTMLElement>(".fm-project-icon");
  if (!tile) return null;
  const box = tile.getBoundingClientRect();
  const size = [Math.round(box.width), Math.round(box.height)];
  if (tile.tagName === "IMG") return { words: "", picture: true, size, clear: null };
  const range = document.createRange();
  range.selectNodeContents(tile);
  const text = range.getBoundingClientRect();
  return {
    words: tile.textContent,
    picture: false,
    size,
    /** The least air between the letters and the tile's outer edge, px. */
    clear: Math.min(text.left - box.left, box.right - text.right),
  };
};

// The captain, on INF-508's plan: "just smaller text to accommodate the same
// size icon", and "slight padding on the letter icons. Maybe just four pixels
// on each side", inside the tile's 1 px border.
test("a project without an icon shows its key inside the picture's own square", async () => {
  const home = subscribed(await seededHome({ projects }));
  const bridge = fakeBridge(home);
  // A label at the edge of the orbit can gain or lose its last letter
  // between languages. Compare the same settled positions in every frame.
  await commands.emulateReducedMotion("reduce");
  await openSize();
  await openWindow(bridge);
  const board = home["inf:tasks:board"];
  if (!board || typeof board === "function") throw new Error("The seeded home read no board");
  bridge.push("inf:tasks", board);

  await expect.poll(() => sun("baby-project")?.picture).toBe(true);
  expect(sun("baby-project")?.size).toEqual([30, 30]);
  for (const { name, key } of projects.filter((project) => !project.icon)) {
    const tile = sun(name);
    expect(tile).toMatchObject({ words: key, picture: false, size: [30, 30] });
    // Half a pixel is a letter's own edge blur.
    expect(tile?.clear, key).toBeGreaterThan(4.5);
  }
});
