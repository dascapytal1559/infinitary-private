import { expect, test } from "vitest";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { openSize, openWindow } from "./window";

// The captain's ask: "animation zindex ordering: make scratch workers (orbits
// in center) sit above other projects", and their later choice to keep that
// order on two canvases, with no third one between the suns and the first mate.

test("Scratch center orbit layers and labels stack above other projects in the rendered stage", async () => {
  const home = subscribed(await seededHome());
  const bridge = fakeBridge(home);
  await openSize();
  await openWindow(bridge);
  const board = home["inf:tasks:board"];
  if (!board || typeof board === "function") throw new Error("The seeded home read no board");
  bridge.push("inf:tasks", board);

  await expect
    .poll(() => ({
      suns: document.querySelectorAll("[data-project-sun]").length,
      layers: [...document.querySelectorAll<HTMLElement>("canvas[data-crew-layer]")].map(
        (canvas) => canvas.dataset.crewLayer,
      ),
      stacked: [...document.querySelectorAll<HTMLElement>("[data-crew-model-anchor]")].filter(
        (anchor) => Number(anchor.style.zIndex || "0") > 0,
      ).length,
    }))
    .toEqual({ suns: 2, layers: ["far", "near"], stacked: 6 });

  // DOM layer order inside [data-crew-formation]:
  // far canvas -> ProjectSuns -> Firstmate -> near canvas -> labels.
  const formation = document.querySelector("[data-crew-formation]");
  if (!formation) throw new Error("Crew formation missing");
  const far = formation.querySelector('canvas[data-crew-layer="far"]');
  const sun = formation.querySelector("[data-project-sun]");
  const firstmate = formation.querySelector('canvas[aria-label^="First mate"]');
  const near = formation.querySelector('canvas[data-crew-layer="near"]');
  const labels = formation.querySelector(".fm-crew-model-names");
  const sequence = [far, sun, firstmate, near, labels];
  for (const node of sequence) expect(node).not.toBeNull();
  for (let i = 0; i < sequence.length - 1; i++) {
    const before = sequence[i] as Node;
    const after = sequence[i + 1] as Node;
    expect(
      before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING,
      `layer ${i} precedes layer ${i + 1}`,
    ).toBeTruthy();
  }

  const zByGroup = () =>
    [...document.querySelectorAll<HTMLElement>("[data-crew-model-anchor]")].map((anchor) => {
      const button = anchor.querySelector<HTMLElement>("[data-crew-model-name]");
      return {
        id: anchor.dataset.crewModelAnchor ?? "",
        computer: button?.dataset.crewComputer ?? "home",
        z: Number(anchor.style.zIndex || "0"),
      };
    });

  const atRest = zByGroup();
  const minScratch = Math.min(...atRest.filter((item) => item.computer === "home").map((i) => i.z));
  const maxOther = Math.max(...atRest.filter((item) => item.computer !== "home").map((i) => i.z));
  expect(minScratch).toBeGreaterThan(maxOther);

  // Focusing another project's label still brings the read label to the front, and blurring restores Scratch on top.
  const shopButton = document.querySelector<HTMLButtonElement>('[data-crew-model-name="shop-1"]');
  if (!shopButton) throw new Error("shop-1 button missing");
  shopButton.focus();
  await expect
    .poll(() => {
      const items = zByGroup();
      const shopZ = items.find((item) => item.id === "shop-1")?.z ?? 0;
      const topZ = Math.max(...items.map((item) => item.z));
      return shopZ === topZ;
    })
    .toBe(true);
  shopButton.blur();
  await expect
    .poll(() => {
      const items = zByGroup();
      const scratchMin = Math.min(...items.filter((i) => i.computer === "home").map((i) => i.z));
      const otherMax = Math.max(...items.filter((i) => i.computer !== "home").map((i) => i.z));
      return scratchMin > otherMax;
    })
    .toBe(true);

  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
