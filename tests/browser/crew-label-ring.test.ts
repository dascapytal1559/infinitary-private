import type { InvokeResponse } from "@shared/ipc";
import { expect, test } from "vitest";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { openSize, openWindow } from "./window";

// The captain's ask that a crewmate's work title stay readable over a project
// icon, and the picked design: a 1 px ring of the stage's colour, --bg-0 at
// 90%, round each letter of every label, all the time.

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

  // The clip that cuts a long title short reaches past the line on every side,
  // and the text inside it still fills the line, so nothing moved.
  const clip = element.getBoundingClientRect();
  const box = line.getBoundingClientRect();
  const room = {
    left: Number.parseFloat(style.paddingLeft),
    right: Number.parseFloat(style.paddingRight),
    top: Number.parseFloat(style.paddingTop),
    bottom: Number.parseFloat(style.paddingBottom),
  };
  for (const side of Object.values(room)) expect(side).toBeGreaterThanOrEqual(1);
  const scale = clip.width / element.offsetWidth;
  expect(clip.left + room.left * scale).toBeCloseTo(box.left, 0);
  expect(clip.right - room.right * scale).toBeCloseTo(box.right, 0);
  expect(clip.top + room.top * scale).toBeCloseTo(box.top, 0);
  expect(clip.bottom - room.bottom * scale).toBeCloseTo(box.bottom, 0);
}
