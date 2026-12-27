import { describe, expect, it } from "vitest";
import { OPTION_SHAPES } from "../../tests/fixtures/optionShapes";
import { questionForms } from "./cardQuestions";

/**
 * INF-1109: a picked option's saved answer reads with a clear break between
 * the option's title and its description, however the card's author marked
 * the description up. A pick made without the card's frame, such as one by a
 * call's voice, saves the words read here from the card's markup.
 */
describe("an option's words read from saved markup", () => {
  it("marks where each title ends, in a label around its control and in one naming its id", () => {
    const wrapped = OPTION_SHAPES.map(
      ({ value, label }) =>
        `<label><input type="radio" name="wrapped" value="${value}"> ${label}</label>`,
    );
    const named = OPTION_SHAPES.map(
      ({ value, label }) =>
        `<input type="radio" id="${value}" name="named" value="${value}"><label for="${value}">${label}</label>`,
    );
    const says = OPTION_SHAPES.map((shape) => shape.says);
    expect(
      questionForms([...wrapped, ...named].join("")).map(({ name, options }) => [
        name,
        options.map((option) => option.label),
      ]),
    ).toEqual([
      ["wrapped", says],
      ["named", says],
    ]);
  });
});
