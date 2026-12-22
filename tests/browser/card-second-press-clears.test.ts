import { FRAME_BRIDGE_VERSION, type FrameAnswer } from "@shared/plugins/bridge";
import { frameCsp } from "@shared/plugins/containment";
import { buildFrameDocument } from "@shared/plugins/frameDocument";
import { expect, test } from "vitest";
import { commands, userEvent } from "vitest/browser";
import { cardStylesheet } from "../../src/renderer/src/cards/prototypeSrcdoc";

/**
 * A second press on a picked option clears it (INF-597, part clear-pick). The
 * captain's ask: "give me a way to deselect my response ... I could just
 * select a bunch of things as I go along one click each". A click, a tap,
 * Space or the option's number key on the picked option clears its question,
 * and Enter keeps it; Something else picked again hides its field and keeps
 * no words; a question the captain may skip shows its Default again. The
 * cleared reading is what the draft keeps for every window, and another
 * window's cleared answer clears the pick here. The body goes through the
 * real bridge, frame document and card stylesheet in a sandboxed frame, as a
 * card's mount draws it, and every press is the browser's own input.
 */

const FRAME = "second-press";

// A review card's sections, as the captain answers them: each asks one
// question with two ways to agree, a no and Something else; the second may
// be skipped and sends its Default.
const BODY = `
  <h3>Panel spacing</h3>
  <p>The fork adds 4 px between rail panels. Upstream draws them flush.</p>
  <fieldset><legend>Keep the panel spacing?</legend>
    <label><input type="radio" name="panel_spacing" value="keep" required> Yes, keep it here only</label>
    <label><input type="radio" name="panel_spacing" value="upstream" required> Yes, and send it upstream</label>
    <label><input type="radio" name="panel_spacing" value="drop" required> No, drop it</label>
    <label><input type="radio" name="panel_spacing" value="other" required data-inf-write-in> Something else</label>
  </fieldset>
  <h3>Select chevrons</h3>
  <fieldset><legend>Keep the select chevrons?</legend>
    <label><input type="radio" name="chevrons" value="keep" data-inf-recommended> Yes, keep them</label>
    <label><input type="radio" name="chevrons" value="drop"> No, drop them</label>
    <label><input type="radio" name="chevrons" value="other" data-inf-write-in> Something else</label>
  </fieldset>`;

const option = (name: string, value: string) => `input[name="${name}"][value="${value}"]`;
const row = (name: string, value: string) => `label:has(> ${option(name, value)})`;

type Reading = { type: string; document?: string; answers?: FrameAnswer[] };

/** The card in its frame, with its form on as a card's mount turns it on; answers every reading the bridge posts. */
async function mount(): Promise<Reading[]> {
  const frame = document.createElement("iframe");
  frame.name = FRAME;
  frame.title = FRAME;
  frame.setAttribute("sandbox", "allow-scripts");
  frame.style.cssText = "width:600px;height:460px;border:0";
  const heard: Reading[] = [];
  addEventListener("message", (event) => {
    if (event.source !== frame.contentWindow) return;
    const data = event.data as Reading;
    heard.push(data);
    if (data.type !== "ready") return;
    for (const message of [
      { type: "keys", pictures: true, escape: false },
      { type: "initialize", document: data.document },
      { type: "form", fill: [], readOnly: false },
    ])
      frame.contentWindow?.postMessage({ fm: FRAME_BRIDGE_VERSION, ...message }, "*");
  });
  frame.srcdoc = buildFrameDocument({
    csp: frameCsp([]),
    theme: "dark",
    style: cardStylesheet(),
    html: BODY,
  });
  document.body.replaceChildren(frame);
  await expect.poll(() => heard.some((message) => message.type === "answers")).toBe(true);
  return heard;
}

/** The newest reading's answer to the question `name`: what the window keeps in the card's draft. */
function answerTo(heard: Reading[], name: string): FrameAnswer | undefined {
  const last = heard.filter((message) => message.type === "answers").at(-1);
  return last?.answers?.find((answer) => answer.name === name);
}

const inFrame = <T, A>(read: (argument: A) => T, argument: A) =>
  commands.evaluateInFrame(FRAME, read.toString(), argument) as Promise<T>;

/** The values picked in the question `name`, as its radios show them. */
const picked = (name: string) =>
  inFrame(
    (question) =>
      [...document.querySelectorAll<HTMLInputElement>(`input[name="${question}"]:checked`)].map(
        (input) => input.value,
      ),
    name,
  );

/** The Something else field of the question `name`: whether it shows, and its words. */
const writeIn = (name: string) =>
  inFrame((question) => {
    const field = document
      .querySelector(`input[name="${question}"][data-inf-write-in]`)
      ?.closest("label")?.nextElementSibling as HTMLTextAreaElement | null;
    return { shown: field ? !field.hidden : false, words: field?.value ?? null };
  }, name);

const ringed = () =>
  inFrame(
    () =>
      [...document.querySelectorAll<HTMLInputElement>("input[data-inf-default-ring]")].map(
        (input) => `${input.name}=${input.value}`,
      ),
    null,
  );

const click = (selector: string) => commands.clickInFrame(FRAME, selector, { x: 0.3, y: 0.5 });

/** The newest reading that holds `values` for the question `name`. */
async function readsValues(heard: Reading[], name: string, values: string[]) {
  await expect.poll(() => answerTo(heard, name)?.values).toEqual(values);
}

test("a click or a tap on a picked option clears it, and the reading the draft keeps has no pick", async () => {
  const heard = await mount();

  await click(row("panel_spacing", "upstream"));
  await readsValues(heard, "panel_spacing", ["upstream"]);
  await click(row("panel_spacing", "upstream"));
  await readsValues(heard, "panel_spacing", []);
  expect(await picked("panel_spacing")).toEqual([]);
  expect(answerTo(heard, "panel_spacing")?.skipped).toBeUndefined();

  // A click on the round itself, not its words, clears as well.
  await click(option("panel_spacing", "keep"));
  await readsValues(heard, "panel_spacing", ["keep"]);
  await click(option("panel_spacing", "keep"));
  await readsValues(heard, "panel_spacing", []);

  // A phone's tap: the browser's own touch, pressed and lifted.
  await commands.holdTouchInFrame(FRAME, row("panel_spacing", "drop"), 40);
  await readsValues(heard, "panel_spacing", ["drop"]);
  await commands.holdTouchInFrame(FRAME, row("panel_spacing", "drop"), 40);
  await readsValues(heard, "panel_spacing", []);
  expect(await picked("panel_spacing")).toEqual([]);

  // A press on another option still moves the pick, never clearing it.
  await click(row("panel_spacing", "keep"));
  await click(row("panel_spacing", "drop"));
  await readsValues(heard, "panel_spacing", ["drop"]);
});

test("Space and the number key clear a picked option, and Enter keeps it", async () => {
  const heard = await mount();

  await click(row("panel_spacing", "keep"));
  await readsValues(heard, "panel_spacing", ["keep"]);
  await userEvent.keyboard(" ");
  await readsValues(heard, "panel_spacing", []);
  await userEvent.keyboard(" ");
  await readsValues(heard, "panel_spacing", ["keep"]);

  await userEvent.keyboard("2");
  await readsValues(heard, "panel_spacing", ["upstream"]);
  await userEvent.keyboard("2");
  await readsValues(heard, "panel_spacing", []);
  await userEvent.keyboard("2");
  await readsValues(heard, "panel_spacing", ["upstream"]);

  // Enter on the picked option takes it and goes on to the next question.
  await inFrame(
    (selector) => document.querySelector<HTMLInputElement>(selector)?.focus(),
    option("panel_spacing", "upstream"),
  );
  await userEvent.keyboard("{Enter}");
  await expect
    .poll(() => inFrame(() => (document.activeElement as HTMLInputElement | null)?.name, null))
    .toBe("chevrons");
  expect(await picked("panel_spacing")).toEqual(["upstream"]);
  expect(answerTo(heard, "panel_spacing")?.values).toEqual(["upstream"]);
});

test("Something else pressed again hides its field and keeps none of its words", async () => {
  const heard = await mount();

  await click(row("panel_spacing", "other"));
  await expect.poll(() => writeIn("panel_spacing")).toEqual({ shown: true, words: "" });
  await userEvent.keyboard("Keep it, but 2 px");
  await expect.poll(() => answerTo(heard, "panel_spacing")?.written).toBe("Keep it, but 2 px");

  await click(row("panel_spacing", "other"));
  await expect.poll(() => writeIn("panel_spacing")).toEqual({ shown: false, words: "" });
  await expect.poll(() => answerTo(heard, "panel_spacing")?.written).toBeUndefined();
  expect(answerTo(heard, "panel_spacing")?.values).toEqual([]);

  await click(row("panel_spacing", "other"));
  await expect.poll(() => writeIn("panel_spacing")).toEqual({ shown: true, words: "" });
});

test("a question the captain may skip, cleared, shows and sends its Default again", async () => {
  const heard = await mount();
  expect(await ringed()).toEqual(["chevrons=keep"]);

  await click(row("chevrons", "drop"));
  await readsValues(heard, "chevrons", ["drop"]);
  expect(await ringed()).toEqual([]);

  await click(row("chevrons", "drop"));
  await expect.poll(() => answerTo(heard, "chevrons")?.skipped).toBe(true);
  expect(answerTo(heard, "chevrons")?.values).toEqual(["keep"]);
  expect(await picked("chevrons")).toEqual([]);
  expect(await ringed()).toEqual(["chevrons=keep"]);
});

test("another window's cleared answer clears the pick here", async () => {
  const heard = await mount();
  await click(row("panel_spacing", "upstream"));
  await click(row("chevrons", "drop"));
  await readsValues(heard, "chevrons", ["drop"]);

  // The answers another window's second press left in the draft.
  const cleared: FrameAnswer[] = [
    { name: "panel_spacing", values: [], changed: false },
    { name: "chevrons", values: ["keep"], changed: false, skipped: true },
  ];
  const frame = document.querySelector<HTMLIFrameElement>(`iframe[name="${FRAME}"]`);
  frame?.contentWindow?.postMessage(
    { fm: FRAME_BRIDGE_VERSION, type: "fill", answers: cleared },
    "*",
  );
  await expect.poll(() => picked("panel_spacing")).toEqual([]);
  expect(await picked("chevrons")).toEqual([]);
  await expect.poll(() => ringed()).toEqual(["chevrons=keep"]);
  await readsValues(heard, "panel_spacing", []);
  expect(answerTo(heard, "chevrons")?.skipped).toBe(true);
});
