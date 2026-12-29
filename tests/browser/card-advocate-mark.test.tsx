import type { AdvocateMark } from "@shared/advocateGuess";
import type { CardAction } from "@shared/cards";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { type FakeBridge, fakeBridge } from "./bridge";
import { draftStandIn, seededHome, subscribed } from "./freshHome";
import { bodyDrawn, inCardBody, shownEntry, stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * The advocate's mark (docs/card-authoring.md, "The advocate's mark"), as the approved preview of
 * it settled: every guessed choice gets one mark, the percent shows once, a guess that lands late
 * moves nothing, only the exact version guessed is marked, and a mark never picks, fills in or
 * sends anything.
 */

const CARD_ID = "card-advocate-mark";
const TITLE = "Plan the search page's first release";
const ACTIONS: CardAction[] = [
  { id: "later", label: "Later", declines: true },
  { id: "go", label: "Build", default: true },
];
// No question here has a default. The language sweep may read the first screen before or after the
// questions put their count in the footer, and a count with defaults in it needs a second row there.
const BODY = `
  <fieldset><legend>What does the first release search?</legend>
    <label><input type="radio" name="scope" value="titles" data-inf-current required> Titles only<br><small class="inf-muted">Ready this week; words inside a page stay unfound.</small></label>
    <label><input type="radio" name="scope" value="both" data-inf-recommended required> Titles and page text<br><small class="inf-muted">Ready next week; the index takes about 200 MB.</small></label>
    <label><input type="radio" name="scope" value="other" data-inf-write-in required> Something else</label>
  </fieldset>
  <fieldset><legend>Which extras come with it?</legend>
    <label><input type="checkbox" name="extras" value="saved"> Saved searches</label>
    <label><input type="checkbox" name="extras" value="recent"> Recent searches</label>
    <label><input type="checkbox" name="extras" value="other" data-inf-write-in> Something else</label>
  </fieldset>
  <label for="host">Where does the index live?</label>
  <select id="host" name="host"><option value="">Choose</option><option value="small">The small server</option><option value="large">The large server</option></select>`;

const GUESS = {
  percent: 86,
  notSure: false,
  fields: [
    { field: "scope", value: "both" },
    { field: "extras", value: "saved" },
    { field: "extras", value: "recent" },
    { field: "host", value: "small" },
  ],
  action: "go",
};

let bridge: FakeBridge;
let offerId: string;

// A page holds one window, so the tests share it and each begins from the switch on with no guess.
beforeAll(async () => {
  const home = subscribed(await seededHome({ title: TITLE, body: BODY, actions: ACTIONS }));
  const listed = home["inf:cards:list"];
  const listedOffer = Array.isArray(listed) ? listed[0]?.offerId : undefined;
  if (!listedOffer) throw new Error("The seeded card has no version");
  offerId = listedOffer;
  bridge = fakeBridge(home);
  bridge.answer("inf:cards:seen-update", { ok: true });
  bridge.answer("inf:cards:draft", draftStandIn([]).change);
  bridge.answer("inf:cards:act", { refusal: "Held for the test." });
  await openSize();
  await openWindow(bridge);
});

beforeEach(async () => {
  await bodyDrawn(TITLE);
  bridge.push("inf:advocate-guess", { on: true, marks: [] });
  await expect.poll(rooms).toBeGreaterThan(0);
  await expect.poll(drawn).toEqual([]);
  await stageAtRest();
});

const guess = (mark: Partial<AdvocateMark> & { offerId: string }) =>
  bridge.push("inf:advocate-guess", {
    on: true,
    marks: [{ cardId: CARD_ID, ...GUESS, ...mark }],
  });

/** The choices that hold a place for the mark, drawn or not. */
const rooms = () =>
  inCardBody(TITLE, () => document.querySelectorAll("[data-inf-advocate-room]").length);

/** Each mark drawn in the body: the option it stands on, its shape, its percent and what it reads out. */
const drawn = () =>
  inCardBody(TITLE, () =>
    [...document.querySelectorAll("[data-inf-advocate]")].map((mark) => {
      const option = mark.closest("label")?.querySelector("input")?.value;
      const line = mark.closest("[data-inf-advocate-line]");
      const percent = getComputedStyle(mark, "::after").content;
      return [
        option ?? (line ? getComputedStyle(line, "::after").content.replaceAll('"', "") : null),
        getComputedStyle(mark, "::before").backgroundColor === "rgba(0, 0, 0, 0)" ? "ring" : "dot",
        percent === "none" ? null : percent.replaceAll('"', ""),
        mark.getAttribute("aria-label"),
      ];
    }),
  );

/** Each mark drawn on a footer button: whether that is the approving one, its percent and what it reads out. */
const buttonMarks = () =>
  [...(shownEntry()?.querySelectorAll("[data-advocate-mark]") ?? [])].map((mark) => [
    mark.closest("button")?.hasAttribute("data-card-action-default"),
    mark.textContent,
    mark.getAttribute("aria-label"),
  ]);

/** Where every part of the body and every footer button stands. */
const places = async () => [
  await inCardBody(TITLE, () =>
    [...document.querySelectorAll("body *:not([data-inf-advocate-room])")].map((part) => {
      const { left, top, width, height } = part.getBoundingClientRect();
      return [part.tagName, left, top, width, height].join(" ");
    }),
  ),
  ...[...(shownEntry()?.querySelectorAll("button") ?? [])].map((button) => {
    const { left, top, width, height } = button.getBoundingClientRect();
    return [button.textContent, left, top, width, height].join(" ");
  }),
];

test("a guess that lands late marks each guessed choice, counts once and moves nothing", async () => {
  const before = await places();

  guess({ offerId });
  await expect.poll(drawn).toEqual([
    ["both", "dot", "86%", "Your advocate's guess, 86% sure"],
    ["saved", "dot", null, "Your advocate's guess"],
    ["recent", "dot", null, "Your advocate's guess"],
    ["The small server", "dot", null, "The small server. Your advocate's guess"],
  ]);
  expect(buttonMarks()).toEqual([[true, "", "Your advocate's guess"]]);
  await stageAtRest();
  expect(await places()).toEqual(before);
  expect(bridge.unanswered).toEqual([]);
});

test("a guess it is not sure of is a ring that says so, and one on a button alone carries the percent there", async () => {
  guess({
    offerId,
    percent: 52,
    notSure: true,
    fields: [{ field: "scope", value: "titles" }],
    action: undefined,
  });
  await expect
    .poll(drawn)
    .toEqual([["titles", "ring", "52%", "Your advocate's guess, 52%, not sure"]]);
  expect(buttonMarks()).toEqual([]);

  guess({ offerId, percent: 74, fields: [] });
  await expect.poll(buttonMarks).toEqual([[true, "74%", "Your advocate's guess, 74% sure"]]);
  await expect.poll(drawn).toEqual([]);
});

test("only the version guessed is marked, and turning the switch off takes every mark and its room away", async () => {
  guess({ offerId });
  await expect.poll(async () => (await drawn()).length).toBe(4);

  // The card was rewritten after the advocate read it.
  guess({ offerId: `${offerId}-older` });
  await expect.poll(drawn).toEqual([]);
  expect(buttonMarks()).toEqual([]);

  guess({ offerId });
  await expect.poll(async () => (await drawn()).length).toBe(4);
  bridge.push("inf:advocate-guess", { on: false, marks: [] });
  await expect.poll(rooms).toBe(0);
  expect(buttonMarks()).toEqual([]);
});

test("a guess picks nothing, starts no draft and leaves the sent answer the captain's alone", async () => {
  guess({ offerId });
  await expect.poll(async () => (await drawn()).length).toBe(4);
  expect(
    await inCardBody(TITLE, () => [
      document.querySelectorAll("input:checked").length,
      (document.querySelector("select") as HTMLSelectElement).value,
    ]),
  ).toEqual([0, ""]);
  expect(bridge.requests("inf:cards:draft")).toEqual([]);

  // The captain picks against the guess, and only that is sent.
  await inCardBody(TITLE, () => {
    (document.querySelector('input[value="titles"]') as HTMLInputElement).click();
  });
  await userEvent.click(page.getByRole("button", { name: /^Build/ }));
  await expect.poll(() => bridge.requests("inf:cards:act").length).toBe(1);
  const [cardId, actionId, , sent] = bridge.requests("inf:cards:act")[0] ?? [];
  expect([cardId, actionId]).toEqual([CARD_ID, "go"]);
  const { answers } = sent as { answers: { name: string; values: string[] }[] };
  expect(answers.find((answer) => answer.name === "scope")?.values).toEqual(["titles"]);
  expect(JSON.stringify(sent)).not.toMatch(/advocate|86/i);
});
