import type { CardAction } from "@shared/cards";
import type { FrameAnswer } from "@shared/plugins/bridge";
import { expect, test } from "vitest";
import { fakeBridge } from "./bridge";
import { draftStandIn, seededHome, subscribed } from "./freshHome";
import { bodyDrawn, inCardBody, stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * A plan part its card never showed before arrives with its proposed careful
 * review tick. The bug, on a plan that packages an app's modules: its planner
 * added part 3, "Install and update modules", with a reason to review it
 * carefully, after the card's answers were first saved, and the part
 * arrived unticked beside its Default tag. The window had put the saved
 * list back whole, though nobody had touched a tick. Against a real home
 * holding the card and an answer to its other question, a revised plan's
 * untouched ticks are the ones it proposes. Once the captain changed a tick,
 * their ticks come back as they left them, and a part added after that
 * arrives unticked (the captain's pick of Kun's design pass, row 14).
 */

const TITLE = "Build the app with a hosted module registry";
const ACTIONS: CardAction[] = [
  { id: "defer", label: "Save and defer" },
  { id: "approve", label: "Approve and build", default: true },
];

type Part = { id: string; title: string; review?: string };
const FOLD: Part = { id: "fold-modules-back", title: "Build every module in the one repository" };
const REGISTRY: Part = {
  id: "separate-releases",
  title: "Package modules and publish them to a registry",
  review: "Decides which code leaves this Mac and reaches other households.",
};
const INSTALLS: Part = {
  id: "module-store",
  title: "Install and update modules from inside the app",
  review: "Lets a page download and run code beside everything the app holds.",
};
const UPDATES: Part = {
  id: "update-channel",
  title: "Publish a nightly update channel",
  review: "Ships code to every household without a click.",
};

/** The plan's question and its part rows, in the markup `planPartsStrip` draws. */
const body = (parts: Part[]) => `
  <p>People download one small app, then install modules from a registry inside it.</p>
  <fieldset><legend>When do updates arrive?</legend>
    <label><input type="radio" name="cadence" value="three-days" data-inf-recommended> Three days after release</label>
    <label><input type="radio" name="cadence" value="nightly"> The next morning</label>
    <label><input type="radio" name="cadence" value="other" data-inf-write-in> Something else</label>
  </fieldset>
  <section class="inf-plan-parts" data-inf-plan-parts>
    <div class="inf-plan-parts-k">When each part and step starts</div>
    <span id="inf-plan-careful-prompt" hidden>Careful review</span>
    <div role="group" aria-labelledby="inf-plan-careful-prompt"><ol>${parts
      .map(
        (part, at) =>
          `<li data-inf-plan-part="${part.id}"><span class="inf-plan-part-n">${at + 1}</span><div><strong>${part.title}</strong><p>Starts when you approve this plan</p><label class="inf-plan-careful"><input type="checkbox" name="careful" value="${part.id}"${part.review ? " checked data-inf-recommended" : ""}> <span>Build part ${at + 1} with a careful review</span></label>${part.review ? `<p class="inf-plan-careful-why">${part.review}</p>` : ""}</div></li>`,
      )
      .join("")}</ol></div>
  </section>`;

/** The answers the window saved from the plan's first version: one question answered, no tick touched. */
const SAVED: FrameAnswer[] = [
  { name: "cadence", values: ["nightly"], labels: ["The next morning"], changed: true },
  {
    name: "careful",
    values: [REGISTRY.id],
    labels: ["Build part 2 with a careful review"],
    changed: false,
  },
];

/** Each part the card shows, with whether its careful review is ticked. */
const ticks = () =>
  inCardBody(TITLE, () =>
    Object.fromEntries(
      [...document.querySelectorAll<HTMLInputElement>('input[name="careful"]')].map((box) => [
        box.value,
        box.checked,
      ]),
    ),
  );
const cadence = () =>
  inCardBody(
    TITLE,
    () => document.querySelector<HTMLInputElement>('input[name="cadence"]:checked')?.value,
  );

test("a part a revision adds arrives with its proposed careful tick, and a tick the captain changed comes back as they left it", async () => {
  const home = subscribed(
    await seededHome({
      title: TITLE,
      body: body([FOLD, REGISTRY]),
      actions: ACTIONS,
      answers: SAVED,
      words: "",
    }),
  );
  const saved = home["inf:cards:drafts"];
  const listed = home["inf:cards:list"];
  if (!Array.isArray(saved) || !saved[0]) throw new Error("The seeded home read no draft");
  if (!Array.isArray(listed) || !listed[0]) throw new Error("The seeded home read no card");
  const drafts = draftStandIn(saved);
  const bridge = fakeBridge(home);
  bridge.answer("inf:cards:seen-update", { ok: true });
  bridge.answer("inf:cards:draft", drafts.change);
  await openSize();
  await openWindow(bridge);
  await bodyDrawn(TITLE);
  await stageAtRest();
  await expect.poll(cadence).toBe("nightly");
  expect(await ticks()).toEqual({ [FOLD.id]: false, [REGISTRY.id]: true });

  // Section: the planner adds a part with a review reason. Nobody touched a
  // tick, so each is the revised plan's own, and the question they answered keeps its pick.
  bridge.push("inf:cards", [{ ...listed[0], body: body([FOLD, REGISTRY, INSTALLS]) }]);
  await expect.poll(async () => Object.keys(await ticks())).toHaveLength(3);
  expect(await ticks()).toEqual({
    [FOLD.id]: false,
    [REGISTRY.id]: true,
    [INSTALLS.id]: true,
  });
  expect(await cadence()).toBe("nightly");

  // Section: the captain clears part 2's tick, and the planner only rewords
  // the plan: the cleared tick stays cleared, though the plan still proposes it.
  await inCardBody(
    TITLE,
    (id) => document.querySelector<HTMLInputElement>(`input[value="${id}"]`)?.click(),
    REGISTRY.id,
  );
  bridge.push("inf:cards", [
    { ...listed[0], body: body([{ ...FOLD, title: "Fold modules back" }, REGISTRY, INSTALLS]) },
  ]);
  await expect
    .poll(() => inCardBody(TITLE, () => document.querySelector("li strong")?.textContent))
    .toBe("Fold modules back");
  await expect.poll(ticks).toEqual({ [FOLD.id]: false, [REGISTRY.id]: false, [INSTALLS.id]: true });

  // Section: the planner adds a fourth part with a review reason. The captain
  // has changed a tick, so their saved list is whole and the new part arrives unticked.
  bridge.push("inf:cards", [
    { ...listed[0], body: body([FOLD, REGISTRY, INSTALLS, UPDATES]) },
  ]);
  await expect.poll(async () => Object.keys(await ticks())).toHaveLength(4);
  expect(await ticks()).toEqual({
    [FOLD.id]: false,
    [REGISTRY.id]: false,
    [INSTALLS.id]: true,
    [UPDATES.id]: false,
  });
  expect(bridge.unanswered).toEqual([]);
});
