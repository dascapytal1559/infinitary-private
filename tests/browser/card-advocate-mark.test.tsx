import type { AdvocateMark } from "@shared/advocateGuess";
import type { CardAction, PastCard } from "@shared/cards";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { type FakeBridge, fakeBridge } from "./bridge";
import { draftStandIn, seededHome, subscribed } from "./freshHome";
import { bodyDrawn, inCardBody, inShown, shownEntry, stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * The advocate's mark (docs/card-authoring.md, "The advocate's mark"), as the approved preview of
 * it settled: every guessed choice gets one mark, the percent shows once, a guess that lands late
 * moves nothing, only the exact version guessed is marked, and a mark never picks, fills in or
 * sends anything. A mark's words show in the app's label on the pointer's rest and on the
 * keyboard's focus alike (docs/keyboard.md, "Facts shown on rest").
 */

const CARD_ID = "card-advocate-mark";
const TITLE = "Plan the search page's first release";
const PAST_ID = "card-advocate-mark-past";
const PAST_OFFER_ID = "of_7q1x8b";
const PAST_TITLE = "Plan the search page's second release";
const ACTIONS: CardAction[] = [
  { id: "later", label: "Later", declines: true },
  { id: "go", label: "Build", default: true },
];
// No question here has a default. The language sweep may read the first screen before or after the
// questions put their count in the footer, and a count with defaults in it needs a second row there.
// "both" holds its title and description in one element, as an author may write them, so the mark has to be found there too.
const BODY = `
  <fieldset><legend>What does the first release search?</legend>
    <label><input type="radio" name="scope" value="titles" data-inf-current required> Titles only<br><small class="inf-muted">Ready this week; words inside a page stay unfound.</small></label>
    <label><input type="radio" name="scope" value="both" data-inf-recommended required> <span>Titles and page text<br><small class="inf-muted">Ready next week; the index takes about 200 MB.</small></span></label>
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
  const home = subscribed(
    await seededHome({ title: TITLE, pastTitle: PAST_TITLE, body: BODY, actions: ACTIONS }),
  );
  const listed = home["inf:cards:list"];
  const listedOffer = Array.isArray(listed) ? listed[0]?.offerId : undefined;
  if (!listedOffer) throw new Error("The seeded card has no version");
  offerId = listedOffer;
  bridge = fakeBridge(home);
  const past = home["inf:cards:past"] as (cardId: string) => PastCard;
  bridge.answer("inf:cards:past", (cardId) => ({ ...past(cardId), offerId: PAST_OFFER_ID }));
  bridge.answer("inf:cards:seen-update", { ok: true });
  bridge.answer("inf:cards:draft", draftStandIn([]).change);
  bridge.answer("inf:cards:act", { refusal: "Held for the test." });
  await openSize();
  await openWindow(bridge);
});

beforeEach(async () => {
  // A past card or Settings that the test before opened stays in front of the live card until it is put away.
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  useShellStore.getState().closeRecord();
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

/** Each mark drawn on a footer button: whether that is the approving one, its percent and what the button says of it. */
const buttonMarks = () =>
  [...(shownEntry()?.querySelectorAll("[data-advocate-mark]") ?? [])].map((mark) => [
    mark.closest("button")?.hasAttribute("data-card-action-default"),
    mark.textContent,
    mark.closest("button")?.getAttribute("aria-description"),
  ]);

/** The words of the label showing in the window, or null. */
const windowLabel = () =>
  document.querySelector<HTMLElement>("[data-icon-label]:not([hidden])")?.textContent ?? null;

/** The words of the label showing in the body of the card titled `title`, or null. */
const bodyLabel = (title: string) =>
  inCardBody(title, () => {
    const label = document.querySelector("[data-inf-advocate-label]:not([hidden])");
    return label && getComputedStyle(label, "::before").content.replaceAll('"', "");
  });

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

test("a guess whose fields name no option in the body carries its percent on its button", async () => {
  guess({ offerId, fields: [{ field: "scope", value: "everything" }] });
  await expect.poll(buttonMarks).toEqual([[true, "86%", "Your advocate's guess, 86% sure"]]);
  expect(await drawn()).toEqual([]);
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
  const { answers } = sent as {
    answers: { name: string; values: string[]; labels?: string[] }[];
  };
  // Its words are the option's own: the room the switch keeps in every option adds none.
  expect(answers.find((answer) => answer.name === "scope")).toMatchObject({
    values: ["titles"],
    labels: ["Titles only · Ready this week; words inside a page stay unfound."],
  });
  expect(JSON.stringify(sent)).not.toMatch(/advocate|86/i);
});

test("a mark's words show on the pointer's rest and on the keyboard's focus, and Esc lets only them go", async () => {
  guess({ offerId });
  await expect.poll(async () => (await drawn()).length).toBe(4);
  const button = inShown("[data-card-action-default]");

  // The mouse may stand on the button since the test before.
  await commands.parkMouse();
  await userEvent.hover(button);
  await expect.poll(windowLabel).toBe("Your advocate's guess");
  await commands.mousePathInFrame(
    { title: `${TITLE} body` },
    'label:has([value="both"]) [data-inf-advocate]',
    [{ x: 0.1, y: 0.5 }],
  );
  await expect.poll(() => bodyLabel(TITLE)).toBe("Your advocate's guess, 86% sure");
  expect(windowLabel()).toBeNull();
  await commands.parkMouse();
  await expect.poll(() => bodyLabel(TITLE)).toBeNull();

  // Tab goes from one question's choices to the next, then to the select.
  await inCardBody(TITLE, () => {
    (document.querySelector('input[value="recent"]') as HTMLInputElement).focus();
  });
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  await expect.poll(() => bodyLabel(TITLE)).toBe("Your advocate's guess");
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => bodyLabel(TITLE)).toBeNull();
  expect(
    await inCardBody(TITLE, () => [
      document.hasFocus(),
      (document.activeElement as HTMLInputElement).value,
    ]),
  ).toEqual([true, "saved"]);

  // With nothing showing, Esc leaves the body for its card as it always does.
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => inCardBody(TITLE, () => document.hasFocus())).toBe(false);
  while (document.activeElement !== button) await userEvent.keyboard("{Tab}");
  await expect.poll(windowLabel).toBe("Your advocate's guess");
});

test("an answered card's marks are Tab stops that say their words, since its choices no longer are", async () => {
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  useShellStore.getState().openPastCard(PAST_ID);
  await expect.element(page.getByRole("region", { name: PAST_TITLE, exact: true })).toBeVisible();
  await stageAtRest();
  await bodyDrawn(PAST_TITLE);
  bridge.push("inf:advocate-guess", {
    on: true,
    marks: [{ cardId: PAST_ID, offerId: PAST_OFFER_ID, ...GUESS }],
  });
  const stops = () =>
    inCardBody(PAST_TITLE, () => [
      ...[...document.querySelectorAll<HTMLElement>("body *")]
        .filter((part) => part.tabIndex === 0 && !part.matches(":disabled"))
        .map((part) => part.getAttribute("aria-label")),
    ]);
  await expect
    .poll(stops)
    .toEqual([
      "Your advocate's guess, 86% sure",
      "Your advocate's guess",
      "Your advocate's guess",
      "The small server. Your advocate's guess",
    ]);
  const button = inShown('[data-past-action="go"]');
  button.focus();
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}{Tab}");
  expect(document.activeElement).toBe(button);
  await expect.poll(windowLabel).toBe("Your advocate's guess");
  expect(button.getAttribute("aria-disabled")).toBe("true");
});

// primitives/predicted-changes.md, "Classing a change": a change only the first mate's computer can
// answer makes its control read as working. From another computer that answer takes a while.
test("the switch reads as working until its answer, keeps the focus and sends one press once", async () => {
  const sent: boolean[] = [];
  let answer: () => void = () => {};
  bridge.answer("inf:settings:advocate-guess:set", (on) => {
    sent.push(on);
    return new Promise((resolve) => {
      answer = () => resolve({ on, marks: [] });
    });
  });
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Appearance", exact: true }));
  const toggle = page.getByRole("switch", { name: "Advocate's guess", exact: true });
  await userEvent.click(toggle);
  await expect.element(toggle).toHaveAttribute("aria-disabled", "true");
  await userEvent.keyboard(" ");
  expect(sent).toEqual([false]);
  expect(document.activeElement).toBe(toggle.element());
  answer();
  await expect.element(toggle).not.toHaveAttribute("aria-disabled");
  await expect.element(toggle).not.toBeChecked();
});
