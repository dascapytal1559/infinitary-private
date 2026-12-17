import { expect, test } from "vitest";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { openSize, openWindow } from "./window";

// INF-274, the captain's ask: "Can we show project icon with three letters?
// Or four, depending on Infinitari's own code name for the project."

const projects = [
  { name: "zdata-ops", key: "ZDO" },
  { name: "wolframe", key: "WOLF" },
  { name: "baby-project", key: "BAP", icon: true },
];

const sun = (name: string) => {
  const found = document.querySelector<HTMLElement>(`[data-project-sun][aria-label="${name}"]`);
  if (!found) return null;
  const tile = found.querySelector<HTMLElement>(".fm-project-icon");
  let inside = false;
  if (tile && tile.tagName !== "IMG") {
    const range = document.createRange();
    range.selectNodeContents(tile);
    const text = range.getBoundingClientRect();
    const box = tile.getBoundingClientRect();
    inside =
      text.left >= box.left &&
      text.right <= box.right &&
      text.top >= box.top &&
      text.bottom <= box.bottom;
  }
  return { words: tile?.textContent ?? null, picture: tile?.tagName === "IMG", inside };
};

test("a project without an icon shows its key on its tile, whole", async () => {
  const home = subscribed(await seededHome({ projects }));
  const bridge = fakeBridge(home);
  await openSize();
  await openWindow(bridge);
  const board = home["inf:tasks:board"];
  if (!board || typeof board === "function") throw new Error("The seeded home read no board");
  bridge.push("inf:tasks", board);

  await expect.poll(() => sun("baby-project")?.picture).toBe(true);
  expect(sun("baby-project")?.words).toBe("");
  expect(sun("zdata-ops")).toEqual({ words: "ZDO", picture: false, inside: true });
  expect(sun("wolframe")).toEqual({ words: "WOLF", picture: false, inside: true });
});
