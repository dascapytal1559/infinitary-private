import { withTradeoffCharts } from "@shared/tradeoffChart";
import { expect, test } from "vitest";
import { commands } from "vitest/browser";
import { OPTION_SHAPES } from "../fixtures/optionShapes";
import { answerTo, mountCardForm } from "./cardForm";

/**
 * INF-1109: a picked option's saved answer reads with a clear break between
 * the option's title and its description, however the card's author marked
 * the description up. The words a pick saves are the ones the card's frame
 * reads from its label, so each body goes through the real bridge, frame
 * document and card stylesheet, and each reading is what the frame posts.
 */

const FRAME = "answer-words";

/** Picks every option of the body on screen. */
const pickAll = () =>
  commands.evaluateInFrame(
    FRAME,
    (() => {
      for (const input of document.querySelectorAll<HTMLInputElement>("input")) input.click();
    }).toString(),
  );

test("a saved answer marks where the title ends in each shape authors write", async () => {
  const heard = await mountCardForm(
    FRAME,
    `<fieldset><legend>Which changes should I make?</legend>${OPTION_SHAPES.map(
      ({ value, label }) =>
        `<label><input type="checkbox" name="changes" value="${value}"> ${label}</label>`,
    ).join("")}</fieldset>`,
  );
  await pickAll();
  await expect
    .poll(() => answerTo(heard, "changes")?.values)
    .toEqual(OPTION_SHAPES.map((shape) => shape.value));
  expect(answerTo(heard, "changes")?.labels).toEqual(OPTION_SHAPES.map((shape) => shape.says));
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
