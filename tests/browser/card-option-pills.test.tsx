import type { CardAction } from "@shared/cards";
import { AS_BUILT_WORDS } from "@shared/plugins/bridge";
import { expect, test } from "vitest";
import { fakeBridge } from "./bridge";
import { seededHome } from "./freshHome";
import { bodyDrawn, inCardBody, stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

const TITLE = "Plan the engine's measuring day";
const ACTIONS: CardAction[] = [
  { id: "go", label: "Approve", default: true },
  { id: "later", label: "Not now", declines: true },
];
/**
 * The captain's card, its options each a title line and a description under it, then one-line options,
 * then options that each wrap title and description in one element, as another card of theirs does.
 */
const BODY = `
  <style>.grid { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 2px 8px } .wrapped small { display: block }</style>
  <fieldset><legend>May one measuring day for the engine run as groundwork, before the climb?</legend>
    <label><input type="radio" name="measure" value="yes" data-inf-recommended required> Yes, run it when its parts are ready<br><small class="inf-muted">One agent for about a day and at most US$25 of the engine's US$200; shows whether a climb is worth your allowance.</small></label>
    <label><input type="radio" name="measure" value="no" data-inf-current required> No, hold it with the climb<br><small class="inf-muted">Spends nothing now; the climb's worth and the new engine's size stay unknown until you start the climb.</small></label>
    <label><input type="radio" name="measure" value="other" data-inf-write-in required> Something else</label>
  </fieldset>
  <fieldset><legend>Which way does the engine start?</legend>
    <label><input type="radio" name="start" value="keep" data-inf-current data-inf-recommended required> Keep it as it is</label>
    <label><input type="radio" name="start" value="change" required> Change it</label>
    <label><input type="radio" name="start" value="other" data-inf-write-in required> Something else</label>
  </fieldset>
  <fieldset class="wrapped"><legend>What should the bots do while the hold stands?</legend>
    <label class="grid"><input type="radio" name="hold" value="move" data-inf-recommended required><span>Move both back<small>A stop can then cut no price.</small></span></label>
    <label><input type="radio" name="hold" value="stay" data-inf-current required><span>Leave both<small>No bot is touched.</small></span></label>
    <label><input type="radio" name="hold" value="other" data-inf-write-in required><span>Something else</span></label>
  </fieldset>`;

type Box = { left: number; right: number; top: number; bottom: number };
type Option = {
  value: string;
  title: Box;
  description: Box | null;
  pills: { words: string; box: Box }[];
};

/**
 * Each tagged option's last line of its title (its words before its description),
 * its description's box, and every pill drawn in its row in the order drawn,
 * wherever the stylesheet generates it: a pill is a ::before or ::after box,
 * so a hidden probe anchored to it reads where it paints.
 */
const readOptions = () =>
  inCardBody(TITLE, () => {
    const box = (rect: DOMRect) => ({
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
    });
    const paints = (element: Element, which: "::before" | "::after") => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(`[data-probe-pill]${which} { anchor-name: --probe-pill; }`);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      element.setAttribute("data-probe-pill", "");
      const probe = document.createElement("div");
      probe.style.cssText =
        "position: fixed; visibility: hidden; margin: 0; position-anchor: --probe-pill;" +
        " left: anchor(left); top: anchor(top); width: anchor-size(width); height: anchor-size(height);";
      document.documentElement.append(probe);
      const rect = box(probe.getBoundingClientRect());
      probe.remove();
      element.removeAttribute("data-probe-pill");
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((one) => one !== sheet);
      return rect;
    };
    return [
      ...document.querySelectorAll(
        "label:has(> input[data-inf-recommended], > input[data-inf-current])",
      ),
    ].map((label) => {
      const control = label.querySelector("input") as HTMLInputElement;
      const small = label.querySelector("small");
      // The title's own text, never a pill: a range over an element would take in its generated boxes.
      const lines: DOMRect[] = [];
      const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
      for (let text = walker.nextNode(); text; text = walker.nextNode()) {
        if (small && small.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_CONTAINED_BY)
          break;
        const range = document.createRange();
        range.selectNodeContents(text);
        lines.push(...[...range.getClientRects()].filter((rect) => rect.width > 0));
      }
      const last = lines.reduce((a, b) => (b.bottom > a.bottom ? b : a));
      const titleLeft = Math.min(
        ...lines.filter((rect) => rect.top === last.top).map((rect) => rect.left),
      );
      const titleRight = Math.max(
        ...lines.filter((rect) => rect.top === last.top).map((rect) => rect.right),
      );
      const pills = [label, ...label.querySelectorAll("*")].flatMap((element) =>
        (["::before", "::after"] as const).flatMap((which) => {
          const words = getComputedStyle(element, which).content;
          return /^"(As built|Recommended|Default)"$/.test(words)
            ? [{ words: JSON.parse(words) as string, box: paints(element, which) }]
            : [];
        }),
      );
      return {
        value: control.value,
        title: { left: titleLeft, right: titleRight, top: last.top, bottom: last.bottom },
        description: small ? box(small.getBoundingClientRect()) : null,
        pills: pills.sort((a, b) => a.box.top - b.box.top || a.box.left - b.box.left),
      };
    });
  }) as Promise<Option[]>;

/**
 * Intent: the captain's words on the option pills, "short options as built is
 * still written before the text ... we should change it to after the text",
 * and "the chips should go to the title instead of the description". Each
 * pill sits on its option's title line, after its words, As built ahead of
 * Recommended, and above any description.
 */
test("an option's As built and Recommended pills follow its title on the title's line, above its description", async () => {
  await openSize();
  await openWindow(fakeBridge(await seededHome({ title: TITLE, body: BODY, actions: ACTIONS })));
  await bodyDrawn(TITLE);
  await stageAtRest();
  const options = await readOptions();
  expect(options.map((option) => [option.value, option.pills.map((pill) => pill.words)])).toEqual([
    ["yes", ["Recommended"]],
    ["no", [AS_BUILT_WORDS]],
    ["keep", [AS_BUILT_WORDS, "Recommended"]],
    ["move", ["Recommended"]],
    ["stay", [AS_BUILT_WORDS]],
  ]);
  for (const option of options) {
    for (const { words, box } of option.pills) {
      const where = `${option.value}'s ${words}`;
      const middle = (box.top + box.bottom) / 2;
      expect(middle, `${where} on the title's line`).toBeGreaterThan(option.title.top);
      expect(middle, `${where} on the title's line`).toBeLessThan(option.title.bottom);
      expect(box.left, `${where} after the title's words`).toBeGreaterThanOrEqual(
        option.title.right,
      );
      if (option.description)
        expect(box.bottom, `${where} above the description`).toBeLessThanOrEqual(
          option.description.top,
        );
    }
  }
});
