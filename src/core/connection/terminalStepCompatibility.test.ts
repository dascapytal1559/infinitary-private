import { TERMINAL_STEP_OP } from "@shared/terminalStep";
import { describe, expect, it } from "vitest";
import { requiredActionCard } from "../orchestrator/requiredActionCard";
import { carriesTerminalStep, terminalStepFor } from "./terminalStepCompatibility";

// The #399 plan (docs/required-actions.md, "A step that runs in your
// terminal"; src/shared/contract-changes/terminal-step.md): Run in Terminal
// shows only in a window in front of a computer the step names, and a
// window from before the change reads the step as one it confirms by hand,
// its command the last instruction.

const COMMAND = "sudo darwin-rebuild switch --flake .#my-mac";
const run = {
  id: "run-in-terminal",
  label: "Run in Terminal",
  effect: {
    kind: "host",
    op: TERMINAL_STEP_OP,
    arg: JSON.stringify({ task: "task-1", generation: 2, on: ["dev-1"] }),
  },
};
const cards = [
  {
    id: "card-rebuild",
    actions: [{ id: "defer", label: "Not now" }, run],
    requiredActions: [
      {
        id: "rebuild",
        instructions: ["Press Run in Terminal."],
        completion: { kind: "terminal" },
        terminal: { command: COMMAND, on: ["dev-1"] },
      },
    ],
  },
];

// INF-197's approved plan (src/shared/contract-changes/administrator-step.md): a Mac window
// draws the password button (and an Android phone, terminalReads.test.ts), and a window from before the
// change reads the command with sudo.
const administratorCard = () => {
  const card = requiredActionCard(
    "task-1",
    {
      requirements: [
        {
          source: "source-1",
          offer: "offer-1",
          action: {
            id: "xcode",
            target: "Build box",
            title: "Finish setting up Xcode",
            consequence: "Until then nothing builds there.",
            instructions: ["Run the command."],
            criterion: "It exits with status 0.",
            prerequisites: [],
            completion: { kind: "terminal" },
            terminal: { command: "xcodebuild -runFirstLaunch", on: ["dev-1"], administrator: true },
          },
        },
      ],
      generation: 1,
      state: "ready",
      cardId: "card-xcode",
      presentedGeneration: 1,
      activatedAt: 1,
    },
    10,
    { filedFrom: () => "INF-1", passwordComputers: () => [{ id: "dev-1", name: "Build box" }] },
  );
  return [card];
};

describe("an administrator step as each window reads it", () => {
  const ids = (cards: unknown) =>
    (cards as ReturnType<typeof administratorCard>)[0]?.actions.map((action) => [
      action.id,
      action.default === true,
    ]);

  it("leads with Run in Terminal where no password field is drawn", () => {
    const read = terminalStepFor(administratorCard(), {
      reads: true,
      here: ["dev-1"],
      administrator: true,
      password: false,
    });
    expect(ids(read)).toEqual([
      ["defer", false],
      ["failed", false],
      ["run-in-terminal", true],
    ]);
  });

  it("gives a window from before the change the command with sudo, in the body and the step", () => {
    const [card] = terminalStepFor(administratorCard(), {
      reads: true,
      here: ["dev-1"],
      administrator: false,
      password: false,
    }) as ReturnType<typeof administratorCard>;
    const sudo = "sudo /bin/sh -c 'xcodebuild -runFirstLaunch'";
    expect(card?.body).toContain(`<pre class="inf-mono">${sudo}</pre>`);
    expect(card?.body).not.toContain("Runs as administrator");
    expect(
      terminalStepFor(
        { terminal: { command: "xcodebuild -runFirstLaunch", on: ["dev-1"], administrator: true } },
        { reads: true, here: ["dev-1"], administrator: false, password: false },
      ),
    ).toEqual({ terminal: { command: sudo, on: ["dev-1"] } });
  });
});

describe("a terminal step as each window reads it", () => {
  it("keeps Run in Terminal in a window in front of a computer the step names", () => {
    expect(
      terminalStepFor(cards, {
        reads: true,
        here: ["dev-1"],
        administrator: true,
        password: false,
      }),
    ).toEqual(cards);
  });

  it("drops Run in Terminal in a window in front of another computer, keeping the step", () => {
    const [card] = terminalStepFor(cards, {
      reads: true,
      here: ["this-mac"],
      administrator: true,
      password: false,
    }) as typeof cards;
    expect(card?.actions.map((action) => action.id)).toEqual(["defer"]);
    expect(card?.requiredActions).toEqual(cards[0]?.requiredActions);
  });

  it("gives a window from before the change a step it confirms by hand, with the command last", () => {
    const [card] = terminalStepFor(cards, {
      reads: false,
      here: ["dev-1"],
      administrator: false,
      password: false,
    }) as typeof cards;
    expect(card?.actions.map((action) => action.id)).toEqual(["defer"]);
    expect(card?.requiredActions).toEqual([
      {
        id: "rebuild",
        instructions: ["Press Run in Terminal.", COMMAND],
        completion: { kind: "manual", label: "I ran it" },
      },
    ]);
  });

  it("drops a completed step's run from a captain action for a window from before the change", () => {
    const captainAction = {
      requirements: [],
      state: "confirmed",
      ran: { runId: "r", computer: "dev-1" },
    };
    expect(
      terminalStepFor(
        { captainAction },
        { reads: false, here: [], administrator: false, password: false },
      ),
    ).toEqual({
      captainAction: { requirements: [], state: "confirmed" },
    });
  });

  it("drops a run still out from a captain action for a window from before the change", () => {
    const captainAction = {
      requirements: [],
      state: "deferred",
      opened: { runId: "r", computer: "dev-1" },
    };
    const frame = JSON.stringify({ captainAction });
    expect(carriesTerminalStep(frame)).toBe(true);
    expect(
      terminalStepFor(JSON.parse(frame), {
        reads: false,
        here: [],
        administrator: false,
        password: false,
      }),
    ).toEqual({
      captainAction: { requirements: [], state: "deferred" },
    });
  });

  // Review finding F8: a reply with no terminal step is neither copied nor serialized.
  it("hands back a reply with no terminal step as the same object", () => {
    const board = { tasks: [{ key: "INF-1", title: "Open a terminal window", status: "open" }] };
    expect(
      terminalStepFor(board, { reads: false, here: [], administrator: false, password: false }),
    ).toBe(board);
    expect(
      terminalStepFor(cards, {
        reads: true,
        here: ["dev-1"],
        administrator: true,
        password: false,
      }),
    ).toBe(cards);
  });

  it("reads a frame as carrying a step only by its fields, never by the word terminal in prose", () => {
    expect(carriesTerminalStep(JSON.stringify({ text: 'Open "terminal" and run it' }))).toBe(false);
    expect(carriesTerminalStep(JSON.stringify(cards))).toBe(true);
  });
});
