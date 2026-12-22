import { AS_BUILT_WORDS } from "@shared/plugins/bridge";
import { expect, test } from "vitest";
import { commands, page } from "vitest/browser";

/**
 * Intent: the captain's words on a review card's charted options, "that as
 * built chip being at the start of a title annoys" them. On a tradeoff chart,
 * as on an option's own row (card-option-pills.test.tsx), each mark's As built
 * pill follows its title's words on the title's line, ahead of Recommended,
 * and above any description: on the spider tiles of three headings and of
 * two, at an iPad's width and at an iPhone's. Where a tile has no room for
 * both on that line, Recommended wraps under the title, still above the
 * description.
 *
 * Intent: the captain's words on the same tiles, "we need color disintction
 * between title and description": a mark's title is drawn in the primary
 * text color and its description muted, whether or not the author marked the
 * description inf-muted.
 *
 * The phone's own card page (`cardHost.ts`) draws the body with the desktop's
 * chart and frame stylesheet, beside a stand-in for the phone's native code.
 */

/** A review card's two charted questions: three headings and two, each drawing spider tiles. */
const BODY = `
  <fieldset><legend>1. How should a question with a tradeoff table look on a narrow card?</legend>
    <label><input type="radio" name="form" value="keep" required data-inf-current> Keep the switch<br><small class="inf-muted">Three forms to try; one more control on every card.</small></label>
    <label><input type="radio" name="form" value="drop" required data-inf-recommended> Drop the switch<br><small>One look everywhere; the chart stays as upstream draws it.</small></label>
    <label><input type="radio" name="form" value="list" required> List on phones</label>
    <label><input type="radio" name="form" value="other" required data-inf-write-in> Something else</label>
    <table data-inf-tradeoff>
      <tr><td></td><th>Ease of use</th><th>Ship fast</th><th>Upstream fit</th></tr>
      <tr data-inf-option="keep"><td>Keep the switch</td><td data-inf-level="medium">a choice</td><td data-inf-level="high">done</td><td data-inf-level="low">a mode</td></tr>
      <tr data-inf-option="drop"><td>Drop the switch</td><td data-inf-level="high">one look</td><td data-inf-level="high">small</td><td data-inf-level="high">upstream's</td></tr>
      <tr data-inf-option="list"><td>List on phones</td><td data-inf-level="medium">two looks</td><td data-inf-level="medium">medium</td><td data-inf-level="medium">new rule</td></tr>
    </table>
  </fieldset>
  <fieldset><legend>2. Where should the renamed check live?</legend>
    <label><input type="radio" name="place" value="as-built" required data-inf-current data-inf-recommended> Leave it where it is<br><small class="inf-muted">One more file; nothing to move.</small></label>
    <label><input type="radio" name="place" value="move" required> Move it beside the intake checks<br><small class="inf-muted">One place to read; a move to review.</small></label>
    <label><input type="radio" name="place" value="delete" required> Delete it</label>
    <label><input type="radio" name="place" value="other" required data-inf-write-in> Something else</label>
    <table data-inf-tradeoff>
      <tr><td></td><th>Maintainability</th><th>Ship fast</th></tr>
      <tr data-inf-option="as-built"><td>Leave it</td><td data-inf-level="medium">one more file</td><td data-inf-level="high">no move</td></tr>
      <tr data-inf-option="move"><td>Move it</td><td data-inf-level="high">one place</td><td data-inf-level="medium">a move</td></tr>
      <tr data-inf-option="delete"><td>Delete it</td><td data-inf-level="low">no check</td><td data-inf-level="high">nothing</td></tr>
    </table>
  </fieldset>`;

/** The pills each mark carries, its option's own tags, in the chart's order. */
const PILLS = [
  ["keep", [AS_BUILT_WORDS]],
  ["drop", ["Recommended"]],
  ["list", []],
  ["as-built", [AS_BUILT_WORDS, "Recommended"]],
  ["move", []],
  ["delete", []],
];

type Box = { left: number; right: number; top: number; bottom: number };
type Mark = {
  value: string;
  title: Box;
  description: Box | null;
  pills: { words: string; box: Box }[];
};

/** The phone's answer to the page's ask for its scripts' hashes, as CardBody.kt and CardWebView.swift give it. */
async function scriptHash(script: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(script));
  return `sha256-${btoa(String.fromCharCode(...new Uint8Array(digest)))}`;
}

/**
 * Each mark's last line of its title (its words before a line break), its
 * description's box, and every pill drawn in it in the order drawn, wherever
 * the stylesheet generates it: a pill is a ::before or ::after box, so a
 * hidden probe anchored to it reads where it paints.
 */
const readMarks = () =>
  commands.evaluateInFrame(
    { title: "Card body" },
    (() => {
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
      return [...document.querySelectorAll("[data-inf-tradeoff-pick]")].map((mark) => {
        const words = mark.querySelector("[data-inf-tradeoff-words]") as HTMLElement;
        const lineBreak = words.querySelector("br");
        // The title's own text, never a pill: a range over an element would take in its generated boxes.
        const lines: DOMRect[] = [];
        const walker = document.createTreeWalker(words, NodeFilter.SHOW_TEXT);
        for (let text = walker.nextNode(); text; text = walker.nextNode()) {
          if (
            lineBreak &&
            lineBreak.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING
          )
            break;
          const range = document.createRange();
          range.selectNodeContents(text);
          lines.push(...[...range.getClientRects()].filter((rect) => rect.width > 0));
        }
        const last = lines.reduce((a, b) => (b.bottom > a.bottom ? b : a));
        const onLast = lines.filter((rect) => rect.top === last.top);
        const small = words.querySelector("small");
        const pills = [mark, ...mark.querySelectorAll("*")].flatMap((element) =>
          (["::before", "::after"] as const).flatMap((which) => {
            const said = getComputedStyle(element, which).content;
            return /^"(As built|Recommended|Default)"$/.test(said)
              ? [{ words: JSON.parse(said) as string, box: paints(element, which) }]
              : [];
          }),
        );
        return {
          value: mark.getAttribute("data-inf-tradeoff-pick"),
          title: {
            left: Math.min(...onLast.map((rect) => rect.left)),
            right: Math.max(...onLast.map((rect) => rect.right)),
            top: last.top,
            bottom: last.bottom,
          },
          description: small ? box(small.getBoundingClientRect()) : null,
          pills: pills.sort((a, b) => a.box.top - b.box.top || a.box.left - b.box.left),
        };
      });
    }).toString(),
  ) as Promise<Mark[]>;

const frameWidth = () =>
  commands.evaluateInFrame(
    { title: "Card body" },
    (() => document.documentElement.clientWidth).toString(),
  ) as Promise<number>;

function expectAfterTitles(marks: Mark[], width: string): void {
  expect(
    marks.map((mark) => [mark.value, mark.pills.map((pill) => pill.words)]),
    width,
  ).toEqual(PILLS);
  for (const mark of marks) {
    for (const { words, box } of mark.pills) {
      const where = `${width}: ${mark.value}'s ${words}`;
      const middle = (box.top + box.bottom) / 2;
      const onTitleLine = middle > mark.title.top && middle < mark.title.bottom;
      // As built always ends the title's line; Recommended follows it there,
      // or under the title where a tile has no room left on that line.
      if (words === AS_BUILT_WORDS || onTitleLine) {
        expect(onTitleLine, `${where} on the title's line`).toBe(true);
        expect(box.left, `${where} after the title's words`).toBeGreaterThanOrEqual(
          mark.title.right,
        );
      } else {
        expect(box.top, `${where} under the title`).toBeGreaterThanOrEqual(mark.title.bottom);
      }
      if (mark.description)
        expect(box.bottom, `${where} above the description`).toBeLessThanOrEqual(
          mark.description.top,
        );
    }
  }
}

/** The body on the phone's card page, mounted once for the file's tests. */
let mounted: Promise<void> | undefined;
const mountBody = () =>
  (mounted ??= (async () => {
    window.webkit = {
      messageHandlers: {
        cardHost: {
          postMessage: async (message) => {
            const asked = message as { type: string; scripts?: string[] };
            return asked.type === "hash"
              ? Promise.all((asked.scripts ?? []).map(scriptHash))
              : null;
          },
        },
      },
    };
    // An iPad Air's portrait width, in points, where a question's tiles sit three across.
    await page.viewport(820, 700);
    await import("../../ios/Infinitary/CardRuntime/cardHost");
    await window.phoneCard.mount({
      body: BODY,
      theme: "dark",
      fill: [],
      readOnly: false,
      actions: [],
      width: "regular",
    });
    await expect.poll(async () => (await readMarks()).length).toBe(PILLS.length);
  })());

test("a charted option's As built pill follows its title on the title's line, on spider tiles of three and two headings, at iPad and iPhone widths", async () => {
  await mountBody();
  await page.viewport(820, 700);
  await expect.poll(frameWidth).toBeGreaterThan(402);
  expectAfterTitles(await readMarks(), "iPad");

  // An iPhone 17's width, in points, where the tiles stack in one column.
  await page.viewport(402, 700);
  await expect.poll(frameWidth).toBeLessThanOrEqual(402);
  expectAfterTitles(await readMarks(), "iPhone");
});

test("a charted option's title is drawn in the primary text color and its description muted", async () => {
  await mountBody();
  const colors = (await commands.evaluateInFrame(
    { title: "Card body" },
    (() => {
      const resolve = (token: string) => {
        const probe = document.createElement("span");
        probe.style.color = `var(${token})`;
        document.body.append(probe);
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
      };
      const primary = resolve("--fg-1");
      const muted = resolve("--fg-3");
      return [...document.querySelectorAll("[data-inf-tradeoff-pick]")].flatMap((mark) => {
        const small = mark.querySelector("small");
        const words = mark.querySelector("[data-inf-tradeoff-words]");
        const title =
          words &&
          [...words.childNodes].find(
            (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
          );
        if (!small || !title?.parentElement) return [];
        return [
          {
            value: mark.getAttribute("data-inf-tradeoff-pick"),
            title: getComputedStyle(title.parentElement).color === primary,
            description: getComputedStyle(small).color === muted,
          },
        ];
      });
    }).toString(),
  )) as { value: string; title: boolean; description: boolean }[];
  expect(colors).toEqual(
    ["keep", "drop", "as-built", "move"].map((value) => ({
      value,
      title: true,
      description: true,
    })),
  );
});
