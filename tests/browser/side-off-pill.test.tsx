import type { ThisMac } from "@shared/devices";
import * as m from "@shared/i18n/messages.generated";
import type { InvokeResponse } from "@shared/ipc";
import { SMALLEST_WINDOW } from "@shared/smallestWindow";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { railStore } from "../../src/renderer/src/plugins/railStore";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { stageAtRest } from "./stack";
import { openWindow } from "./window";

// The captain's ask: "move this panel ... such that it is center to the
// animation box". With every panel on one side of the window hidden (Kun's
// design pass, row 47), the crew stands in the middle of the room the other
// side leaves (docs/renderer.md,
// "Sides"); the top bar's project pill, and the row it opens into, stand
// over the crew there too. The bar's left part still stops short of the pill
// once a side moves it (the design skill's ProjectFocus), with this
// computer controlling another one, whose long name and folded work notice
// fill that part, as in tests/browser/top-bar-pill-room.test.tsx.

const PROJECTS = [
  { repoId: "repo-inf", name: "infinitary", key: "INF" },
  { repoId: "repo-web", name: "website", key: "WEB" },
  { repoId: "repo-lab", name: "quota-lab", key: "LAB" },
];

const CONTROLLING: ThisMac = {
  role: "view",
  name: "Alexandria's MacBook Pro (2)",
  address: "192.168.1.20",
  joinedAt: 1,
  contact: "in-reach",
  readOnly: null,
  heardAt: 1,
  caughtUp: 0,
  runsWork: true,
  workSetup: { state: "blocked", reason: "background-off" },
};

const box = (selector: string) => document.querySelector(selector)?.getBoundingClientRect() ?? null;
const middleOf = (selector: string) => {
  const read = box(selector);
  return read ? read.left + read.width / 2 : null;
};
/** How far the pill's middle stands from the crew's, px. */
const offCrew = (selector: string) => {
  const crew = middleOf("[data-crew-scene]");
  const pill = middleOf(selector);
  return crew === null || pill === null ? null : Math.abs(pill - crew);
};
/** The room between the bar's left part and the pill, px: never below 0. */
const clearOfStart = () => {
  const start = box("[data-topbar-start]");
  const pill = box("[data-project-focus-pill]");
  return start && pill ? pill.left - start.right : null;
};
const railWidth = (side: "left" | "right") => box(`[data-rail="${side}"]`)?.width ?? 0;

/** The panels each rail shows now, as the person sees them there. */
const panelsOn = (side: "left" | "right") =>
  [
    ...document.querySelectorAll<HTMLElement>(
      `[data-rail="${side}"] > [data-side-panel]:not([hidden])`,
    ),
  ].map((panel) => panel.dataset.sidePanel ?? "");

/** A roomy window, where the open row fits between the bar's two groups. */
const ROOMY = { width: 1512, height: 982 };

test("the project pill and its row stand over the crew with either side showing nothing, and the bar's left part stops short of it", async () => {
  const home = subscribed(await seededHome({ projects: PROJECTS }));
  const preferences = home["inf:shell:preferences"] as InvokeResponse<"inf:shell:preferences">;
  const bridge = fakeBridge(home);
  bridge.answer("inf:devices:this-mac", CONTROLLING);
  await page.viewport(ROOMY.width, ROOMY.height);
  await openWindow(bridge);
  await expect.poll(() => box("[data-project-focus-pill]")).not.toBeNull();
  await expect.poll(() => box("[data-crew-scene]")).not.toBeNull();
  await expect
    .element(page.getByRole("button", { name: m.viewWorkNotNow(), exact: true }))
    .toBeVisible();
  await userEvent.click(page.getByRole("button", { name: m.viewWorkNotNow(), exact: true }));
  await expect.poll(() => box("[data-work-setup-line]")).not.toBeNull();
  // Tasks draws nothing in a page (its frame's code is empty here), so the
  // right rail shows nothing from the start and Activity is the left's only panel.
  expect(panelsOn("left")).toEqual(["activity"]);
  expect(panelsOn("right")).toEqual([]);

  // Section: nothing on the right, a panel open on the left, as the captain's window had it.
  railStore.expand("activity");
  await stageAtRest();
  // The crew moved right of the window's middle by half the left rail.
  // Polled as one reading, since the rail is still opening while the crew moves.
  await expect
    .poll(() => (middleOf("[data-crew-scene]") ?? 0) - ROOMY.width / 2 - railWidth("left") / 2)
    .toBeCloseTo(0, 0);
  expect(railWidth("left")).toBeGreaterThan(0);
  await expect.poll(() => offCrew("[data-project-focus-pill]")).toBeLessThan(1);

  // Section: the row opens around the same middle.
  const pill = new RegExp(`^${m.shellProjectFocusPill({ words: "" })}`);
  await userEvent.click(page.getByRole("button", { name: pill }));
  await expect.poll(() => box('[data-project-focus="open"]')).not.toBeNull();
  await expect.poll(() => offCrew('[data-project-focus="open"]')).toBeLessThan(1);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => box('[data-project-focus="closed"]')).not.toBeNull();

  // Section: at the smallest window the long name and the folded notice
  // fill the bar's left part up to the pill.
  await page.viewport(SMALLEST_WINDOW.width, SMALLEST_WINDOW.height);
  await stageAtRest();
  await expect.poll(() => offCrew("[data-project-focus-pill]")).toBeLessThan(1);
  await expect.poll(() => clearOfStart()).toBeGreaterThanOrEqual(0);

  // Section: the left side showing nothing instead, Activity open on the
  // right, moved there by the core's push of the layout a person's drag
  // writes. The pill moves left of the window's middle with nothing in the
  // bar resized, and the bar's left part gives up the room it loses.
  bridge.push("inf:shell:preferences", {
    ...preferences,
    layout: {
      ...railStore.layout(),
      arrangement: { left: { top: [], bottom: [] }, right: { top: [], bottom: ["activity"] } },
    },
  });
  await expect.poll(() => panelsOn("right")).toEqual(["activity"]);
  expect(panelsOn("left")).toEqual([]);
  await stageAtRest();
  await expect
    .poll(
      () =>
        SMALLEST_WINDOW.width / 2 - (middleOf("[data-crew-scene]") ?? 0) - railWidth("right") / 2,
    )
    .toBeCloseTo(0, 0);
  expect(railWidth("right")).toBeGreaterThan(0);
  await expect.poll(() => offCrew("[data-project-focus-pill]")).toBeLessThan(1);
  await expect.poll(() => clearOfStart()).toBeGreaterThanOrEqual(0);
});
