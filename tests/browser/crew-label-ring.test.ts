import type { InvokeResponse } from "@shared/ipc";
import { expect, test } from "vitest";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { openSize, openWindow } from "./window";

// The captain's ask that a crewmate's work title stay readable over a project
// icon, and the picked design: a 1 px ring of the stage's colour, --bg-0 at
// 90%, round each letter of every label, all the time. INF-1371 (from INF-1180)
// replaces the 3 px backdrop-filter blur with a soft stage-colour radial fade
// so moving crew labels stop triggering per-frame compositor blur readbacks.

/** An `rgb()` or `color(srgb …)` value as channels out of 255 and its alpha. */
function channels(color: string): { rgb: number[]; alpha: number } {
  const [r = 0, g = 0, b = 0, alpha = 1] = (color.match(/[\d.]+/g) ?? []).map(Number);
  const scale = color.startsWith("color(srgb") ? 255 : 1;
  return { rgb: [r, g, b].map((channel) => Math.round(channel * scale)), alpha };
}

/** The stage's own colour, as the theme on screen resolves it. */
function stageColour(): number[] {
  const probe = document.createElement("span");
  probe.style.color = "var(--bg-0)";
  document.body.append(probe);
  const { rgb } = channels(getComputedStyle(probe).color);
  probe.remove();
  return rgb;
}

test("a crew label's letters carry a ring of the stage's colour that its own box does not clip", async () => {
  const home = subscribed(await seededHome());
  const bridge = fakeBridge(home);
  await openSize();
  await openWindow(bridge);
  const board = home["inf:tasks:board"];
  if (!board || typeof board === "function") throw new Error("The seeded home read no board");
  bridge.push("inf:tasks", board);
  const lines = () => [...document.querySelectorAll<HTMLElement>(".fm-crew-label-words")];
  await expect.poll(() => lines()[0]?.getBoundingClientRect().width ?? 0).toBeGreaterThan(0);
  const prefs = home["inf:shell:preferences"] as InvokeResponse<"inf:shell:preferences">;
  const choose = (crewLabels: "model" | "short") =>
    bridge.push("inf:shell:preferences", {
      ...prefs,
      appearance: { ...prefs.appearance, crewLabels },
    });
  // Model mode: the model label carries the ring.
  choose("model");
  await expect.poll(() => lines().map((words) => words.textContent)).toEqual(["mock-1"]);
  for (const words of lines()) expectRing(words);
  // Short title mode (the default): the short title carries the same unclipped ring.
  choose("short");
  await expect.poll(() => lines().map((words) => words.textContent)).toEqual(["Tide chart labels"]);
  for (const words of lines()) expectRing(words);
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});

function expectRing(element: HTMLElement): void {
  const line = element.parentElement;
  if (!line) throw new Error("A label line's words stand alone");
  const style = getComputedStyle(element);

  // The stroke straddles each letter's edge and the fill covers its inner half.
  expect(style.webkitTextStrokeWidth).toBe("2px");
  expect(style.paintOrder).toBe("stroke");
  expect(channels(style.webkitTextStrokeColor)).toEqual({ rgb: stageColour(), alpha: 0.9 });

  // The clip that cuts a long title short reaches at least the 1 px ring past
  // the words on every side, and the words fill the line, so nothing moved.
  expect(style.overflowX).toBe("clip");
  expect(style.overflowY).toBe("clip");
  expect(Number.parseFloat(style.overflowClipMargin)).toBeGreaterThanOrEqual(1);
  const words = element.getBoundingClientRect();
  const box = line.getBoundingClientRect();
  expect(words.left).toBeCloseTo(box.left, 0);
  expect(words.right).toBeCloseTo(box.right, 0);
  expect(words.top).toBeCloseTo(box.top, 0);
  expect(words.bottom).toBeCloseTo(box.bottom, 0);

  // INF-1371: no moving crew label element or pseudo-element may use
  // backdrop-filter; a layout-contained soft radial fade clears crossing text.
  for (const node of [line, ...line.querySelectorAll<HTMLElement>("*")]) {
    expect(getComputedStyle(node).backdropFilter).toBe("none");
    expect(getComputedStyle(node, "::before").backdropFilter).toBe("none");
    expect(getComputedStyle(node, "::after").backdropFilter).toBe("none");
  }
  const fade = line.querySelector<HTMLElement>(".fm-crew-label-fade");
  expect(fade).not.toBeNull();
  if (!fade) return;
  const fadeBefore = getComputedStyle(fade, "::before");
  expect(getComputedStyle(fade).contain).toBe("layout");
  expect(fadeBefore.boxShadow).toBe("none");
  expect(fadeBefore.backgroundImage).toMatch(/^radial-gradient\(/);
}
