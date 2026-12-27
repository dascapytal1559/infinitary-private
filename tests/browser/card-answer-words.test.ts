import { questionForms } from "@shared/cardQuestions";
import { withTradeoffCharts } from "@shared/tradeoffChart";
import { expect, test } from "vitest";
import { commands } from "vitest/browser";
import { answerTo, mountCardForm } from "./cardForm";

/**
 * INF-1109: a picked option's saved answer reads with a clear break between
 * the option's title and its description, however the card's author marked
 * the description up. The words a pick saves are the ones the card's frame
 * reads from its label, so each body goes through the real bridge, frame
 * document and card stylesheet, and each reading is what the frame posts. A
 * pick made without the frame, such as one by a call's voice, saves the words
 * the host reads from the card's markup, which say the same.
 */

const FRAME = "answer-words";

/** The shapes card authors write an option's label in, and the line a saved answer keeps for each. */
const SHAPES: { value: string; label: string; says: string }[] = [
  {
    value: "break-and-small",
    label:
      'Keep the switch<br>\n      <small class="inf-muted">Three forms to try; one more control.</small>',
    says: "Keep the switch · Three forms to try; one more control.",
  },
  {
    // The reported card: its own style sets the <small> on a line, with no break in the markup.
    value: "small-alone",
    label:
      "From the <b>second</b> run, on each release card<small>The team's count and mine.</small>",
    says: "From the second run, on each release card · The team's count and mine.",
  },
  {
    value: "block",
    label: "Move it beside the intake checks<div>One place to read.<p>A move to review.</p></div>",
    says: "Move it beside the intake checks · One place to read. · A move to review.",
  },
  {
    value: "muted-on-the-same-line",
    label: '<b>Notes site</b><span class="inf-mono inf-muted">https://notes.example</span>',
    says: "Notes site · https://notes.example",
  },
  {
    value: "own-dot",
    label: 'Leave it as built <span class="inf-muted">· no change</span>',
    says: "Leave it as built · no change",
  },
  {
    value: "own-brackets",
    label: "Refurbished<br><small>(one year's warranty)</small>",
    says: "Refurbished (one year's warranty)",
  },
  {
    value: "one-line",
    label: "Run <code>pnpm check</code> before <em>every</em> push, <b>not</b> on a timer",
    says: "Run pnpm check before every push, not on a timer",
  },
];

/** Picks every option of the body on screen. */
const pickAll = () =>
  commands.evaluateInFrame(
    FRAME,
    (() => {
      for (const input of document.querySelectorAll<HTMLInputElement>("input")) input.click();
    }).toString(),
  );

test("a saved answer marks where the title ends in each shape authors write", async () => {
  const body = `<fieldset><legend>Which changes should I make?</legend>${SHAPES.map(
    ({ value, label }) =>
      `<label><input type="checkbox" name="changes" value="${value}"> ${label}</label>`,
  ).join("")}</fieldset>`;
  const says = SHAPES.map((shape) => shape.says);
  const heard = await mountCardForm(FRAME, body);
  await pickAll();
  await expect
    .poll(() => answerTo(heard, "changes")?.values)
    .toEqual(SHAPES.map((shape) => shape.value));
  expect(answerTo(heard, "changes")?.labels).toEqual(says);
  expect(questionForms(body)[0]?.options.map((option) => option.label)).toEqual(says);
});

test("a saved answer marks a line only the card's own style draws, and a second label", async () => {
  const heard = await mountCardForm(
    FRAME,
    `<style>.why { display: block } .row { display: grid }</style>
    <fieldset><legend>Which reports should I send?</legend>
      <label><input type="checkbox" name="reports" value="styled"> List on phones<span class="why">Two looks to keep.</span></label>
      <label><input type="checkbox" name="reports" value="grid"> <span class="row"><span>Weekly report</span><span>One email on Monday.</span></span></label>
      <input type="checkbox" id="daily" name="reports" value="two-labels"><label for="daily">Daily report</label>
      <label for="daily">One email each morning.</label>
    </fieldset>`,
  );
  await pickAll();
  await expect
    .poll(() => answerTo(heard, "reports")?.labels)
    .toEqual([
      "List on phones · Two looks to keep.",
      "Weekly report · One email on Monday.",
      "Daily report · One email each morning.",
    ]);
});

test("a pick on a tradeoff chart saves the same words", async () => {
  const heard = await mountCardForm(
    FRAME,
    withTradeoffCharts(`
    <style>.option small { display: block }</style>
    <fieldset><legend>From when does a check's time count?</legend>
      <div class="option"><input type="radio" id="warm" name="count_from" value="warm" required data-inf-recommended><label for="warm">From the second run<small>The count judges what lasts.</small></label></div>
      <div class="option"><input type="radio" id="first" name="count_from" value="first" required data-inf-current><label for="first">From its first run<small>Every run counts.</small></label></div>
      <table data-inf-tradeoff><tr><td></td><th>Reliability</th><th>Ship fast</th></tr>
        <tr data-inf-option="warm"><td>Second run</td><td data-inf-level="medium">slow start stays</td><td data-inf-level="high">few misses</td></tr>
        <tr data-inf-option="first"><td>First run</td><td data-inf-level="medium">slow start stays</td><td data-inf-level="low">many misses</td></tr></table>
    </fieldset>`),
  );
  await commands.clickInFrame(FRAME, '[data-inf-tradeoff-pick="warm"]', { x: 0.3, y: 0.5 });
  await expect
    .poll(() => answerTo(heard, "count_from"))
    .toMatchObject({
      values: ["warm"],
      labels: ["From the second run · The count judges what lasts."],
    });
});
