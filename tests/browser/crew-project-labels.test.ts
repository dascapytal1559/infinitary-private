import { expect, test } from "vitest";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { openSize, openWindow } from "./window";

// INF-219, the captain's ask: "a toggle settings in appearance that allows us
// to toggle between project icon and project names".

const suns = () =>
  [...document.querySelectorAll<HTMLElement>("[data-project-sun]")].map((sun) => ({
    label: sun.getAttribute("aria-label"),
    words: sun.textContent,
    name: sun.querySelectorAll(".fm-project-sun-name").length,
  }));

test("Names puts each project's name where its icon was", async () => {
  const home = subscribed(await seededHome());
  const bridge = fakeBridge(home);
  await openSize();
  await openWindow(bridge);
  const board = home["inf:tasks:board"];
  if (!board || typeof board === "function") throw new Error("The seeded home read no board");
  bridge.push("inf:tasks", board);

  await expect.poll(() => suns().length).toBe(2);
  for (const sun of suns()) {
    expect(sun.name).toBe(1);
    expect(sun.words).toBe(sun.label);
  }
});
