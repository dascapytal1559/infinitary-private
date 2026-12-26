import { SPELLINGS, type Spelling } from "@shared/codeNames";
import { TERMINAL_STEP_OP } from "@shared/terminalStep";
import { describe, expect, it, vi } from "vitest";
import { requiredActionCard } from "../orchestrator/requiredActionCard";
import { EventJournal, type JournalEntry, pushFrameIn } from "./journal";
import {
  carriesTerminalStep,
  type TerminalStepReads,
  terminalReadsOf,
  terminalStepFor,
  terminalStepFrames,
} from "./terminalStepCompatibility";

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

// INF-197's approved plan (src/shared/contract-changes/administrator-step.md): only a Mac window or
// a phone draws the password button, and a window from before the change reads the command with sudo.
const NAMES: Record<string, string> = { "this-mac": "Studio", "dev-1": "Build box" };
const administratorCard = (on = ["dev-1"]) => {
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
            terminal: { command: "xcodebuild -runFirstLaunch", on, administrator: true },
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
    {
      filedFrom: () => "INF-1",
      passwordComputers: (named) => named.map((id) => ({ id, name: NAMES[id] ?? id })),
    },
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
      ["confirm", false],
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

// The captain's ask (INF-199): the iPhone and iPad draw the password field once their hello lists
// the change, as a Mac window does; one that does not list it, and a window on another system, do not.
describe("which windows draw the password field", () => {
  const ids = (cards: unknown) =>
    (cards as ReturnType<typeof administratorCard>)[0]?.actions.map((action) => [
      action.id,
      action.default === true,
    ]);
  const phone = (changes: string[] | undefined) =>
    terminalReadsOf({ device: { id: "phone-1" }, changes, phone: true, helloSystem: "ios" }, false);

  it("gives a phone that lists the change the password button and no Run in Terminal place", () => {
    const reads = phone(["administrator-step"]);
    expect(reads).toMatchObject({ administrator: true, password: true, here: [] });
    expect(ids(terminalStepFor(administratorCard(), reads))).toEqual([
      ["defer", false],
      ["failed", false],
      ["run-with-password", true],
      ["confirm", false],
    ]);
  });

  it("gives a phone that lists only this change the command with sudo among the instructions", () => {
    const reads = phone(["administrator-step"]);
    expect(reads.reads).toBe(false);
    const step = {
      id: "xcode",
      instructions: ["Run the command."],
      completion: { kind: "terminal" },
      terminal: { command: "xcodebuild -runFirstLaunch", on: ["dev-1"], administrator: true },
    };
    expect(terminalStepFor([step], reads)).toEqual([
      {
        id: "xcode",
        instructions: ["Run the command.", "sudo /bin/sh -c 'xcodebuild -runFirstLaunch'"],
        completion: { kind: "manual", label: expect.any(String) },
      },
    ]);
  });

  it("gives a phone that does not list the change the command with sudo and no button", () => {
    const reads = phone(["terminal-step"]);
    expect(reads).toMatchObject({ administrator: false, password: false });
    const [card] = terminalStepFor(administratorCard(), reads) as ReturnType<
      typeof administratorCard
    >;
    expect(card?.actions.map((action) => action.id)).not.toContain("run-with-password");
    expect(card?.body).toContain("sudo /bin/sh -c 'xcodebuild -runFirstLaunch'");
  });

  const window = (system: "macos" | "windows", onThisMac: boolean) =>
    terminalReadsOf(
      {
        device: { id: "view-1", onThisMac },
        changes: ["administrator-step"],
        phone: false,
        helloSystem: system,
      },
      false,
    );

  it("gives a Mac window on the home's Mac the field and a Windows window none", () => {
    expect([window("macos", true).password, window("windows", true).password]).toEqual([
      true,
      false,
    ]);
  });

  // The captain's choice (INF-912): one way per card in another computer's window, Run over SSH.
  // SSH reaches only the first mate's computer, so a step that does not name it had no way left
  // there (INF-1021) and keeps the field.
  it("gives a Mac window on another computer the button only on a step that does not name the first mate's computer", () => {
    const offers = (system: "macos" | "windows", on: string[]) =>
      ids(terminalStepFor(administratorCard(on), window(system, false)))?.some(
        ([id]) => id === "run-with-password",
      );
    expect({
      linkedOnly: offers("macos", ["dev-1"]),
      homeOnly: offers("macos", ["this-mac"]),
      both: offers("macos", ["dev-1", "this-mac"]),
      linkedOnlyOnWindows: offers("windows", ["dev-1"]),
    }).toEqual({ linkedOnly: true, homeOnly: false, both: false, linkedOnlyOnWindows: false });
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
        completion: { kind: "manual", label: "I ran it myself" },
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

// INF-15578's plan, part terminal-once: a pushed frame's terminal steps are
// rewritten once per set of reads on the payload object, and a frame the
// rewrite leaves alone goes out as the journal wrote it; what each window
// reads stays as it was.

/** A push recorded as the connection records one, with the Activity stamp an event that changes Activity carries. */
function recorded(
  channel: string,
  payload: unknown,
  stamp: { changesFeed?: true } = {},
): JournalEntry {
  return new EventJournal().record(
    (seq) => JSON.stringify({ t: "push", seq, channel, payload, ...stamp }),
    channel,
  );
}

// Field record: the board's delivery evidence quoted a terminal step's
// operation in prose, so the board carries a mark and nothing to rewrite.
const board = {
  tasks: [
    {
      key: "INF-15578",
      title: "Plan: measure the freeze record's places on a real record copy",
      status: "done",
      delivery: { evidence: `Pressed the card's ${TERMINAL_STEP_OP} action on the paired Mac.` },
    },
  ],
};

describe("a push's terminal steps for each window", () => {
  it("sends a frame the rewrite leaves unchanged as the journal wrote it, without parsing or writing it", () => {
    const entry = recorded("inf:tasks", board);
    expect(carriesTerminalStep(entry.frame)).toBe(true);
    const reads = { reads: true, here: ["dev-1"], administrator: false, password: false };
    const parse = vi.spyOn(JSON, "parse");
    const write = vi.spyOn(JSON, "stringify");
    try {
      const pushed = terminalStepFrames(entry, { payload: board });
      expect(pushed(entry.frame, "inf", reads)).toBe(entry.frame);
      expect(pushed(entry.frame, "inf", { ...reads, here: ["dev-1", "this-mac"] })).toBe(
        entry.frame,
      );
      // A window catching up with reads a pushed window already had is not parsed either.
      expect(terminalStepFrames(entry)(entry.frame, "inf", reads)).toBe(entry.frame);
      expect(parse).not.toHaveBeenCalled();
      expect(write).not.toHaveBeenCalledWith(expect.objectContaining({ payload: board }));
      expect(write).not.toHaveBeenCalledWith(expect.objectContaining({ t: "push" }));
    } finally {
      parse.mockRestore();
      write.mockRestore();
    }
  });
});

/** The reference every grouped frame must equal: each window's frame parsed, walked and written on its own. */
function eachWindowAlone(text: string, reads: TerminalStepReads): string {
  if (!carriesTerminalStep(text)) return text;
  const frame = JSON.parse(text);
  return JSON.stringify({ ...frame, payload: terminalStepFor(frame.payload, reads) });
}

describe("formal verification: every window reads a push as if its frame were rewritten alone", () => {
  // Rule: for any push and any windows, each window is sent the same frame text
  // as when each window's frame was parsed, walked and written on its own.
  const payloads: [string, unknown][] = [
    ["cards with a step on dev-1", cards],
    ["a board quoting the step's operation", board],
    [
      "a done step's captain action",
      {
        captainAction: {
          requirements: [],
          state: "confirmed",
          ran: { runId: "r", computer: "dev-1" },
        },
      },
    ],
    [
      "a step still out",
      {
        captainAction: {
          requirements: [],
          state: "deferred",
          opened: { runId: "r", computer: "dev-1" },
        },
      },
    ],
    ["cards with no step", [{ id: "card-plain", actions: [{ id: "defer", label: "Not now" }] }]],
    ["nothing", null],
  ];
  const reads: TerminalStepReads[] = [
    { reads: false, here: ["dev-1"], administrator: false, password: false },
    { reads: false, here: [], administrator: false, password: false },
    { reads: true, here: ["dev-1"], administrator: false, password: false },
    { reads: true, here: ["this-mac"], administrator: false, password: false },
    { reads: true, here: ["this-mac", "dev-1"], administrator: false, password: false },
    { reads: true, here: ["dev-1", "this-mac"], administrator: false, password: false },
  ];
  type Window = { reads: TerminalStepReads; spelling: Spelling; rewritten: boolean };
  const windows: Window[] = reads.flatMap((read) =>
    SPELLINGS.flatMap((spelling) =>
      [false, true].map((rewritten) => ({ reads: read, spelling, rewritten })),
    ),
  );
  // What cardPushFor hands on: the journal's frame in the window's spelling,
  // or, for a window it rewrote, its own new text with the marks still in it.
  const cardText = (entry: JournalEntry, window: Window): string => {
    const spelled = pushFrameIn(entry, window.spelling);
    if (!window.rewritten) return spelled;
    const frame = JSON.parse(spelled);
    return JSON.stringify({ ...frame, payload: { read: frame.payload } });
  };

  // Pairs reach every cache a later window can hit: the reads, written and
  // unchanged sets are filled by one window and read by the next.
  // The Activity stamp (`feed-push-stamp.md`) rides beside the payload, so a
  // stamped push is checked too: a rewrite that dropped it would leave a phone
  // with Activity it never reads again.
  const stamps: { changesFeed?: true }[] = [{}, { changesFeed: true }];
  it("bounded: every run of up to 2 of 24 windows, each payload, stamped or not, pushed then caught up and the other way round", () => {
    const runs: Window[][] = [];
    for (const a of windows) {
      runs.push([a]);
      for (const b of windows) runs.push([a, b]);
    }
    let cases = 0;
    for (const [name, payload] of payloads)
      for (const stamp of stamps)
        for (const run of runs) {
          const expected = (entry: JournalEntry) =>
            run.map((window) => eachWindowAlone(cardText(entry, window), window.reads));
          const pushThenCatchUp = recorded("inf:cards", payload, stamp);
          const pushed = terminalStepFrames(pushThenCatchUp, { payload, ...stamp });
          const sent = run.map((window) =>
            pushed(cardText(pushThenCatchUp, window), window.spelling, window.reads),
          );
          const caughtUp = run.map((window) =>
            terminalStepFrames(pushThenCatchUp)(
              cardText(pushThenCatchUp, window),
              window.spelling,
              window.reads,
            ),
          );
          const catchUpThenPush = recorded("inf:cards", payload, stamp);
          const caughtUpFirst = run.map((window) =>
            terminalStepFrames(catchUpThenPush)(
              cardText(catchUpThenPush, window),
              window.spelling,
              window.reads,
            ),
          );
          const pushedLater = terminalStepFrames(catchUpThenPush, { payload, ...stamp });
          const sentLater = run.map((window) =>
            pushedLater(cardText(catchUpThenPush, window), window.spelling, window.reads),
          );
          const want = expected(pushThenCatchUp);
          const wantLater = expected(catchUpThenPush);
          if (
            sent.some((text, i) => text !== want[i]) ||
            caughtUp.some((text, i) => text !== want[i]) ||
            caughtUpFirst.some((text, i) => text !== wantLater[i]) ||
            sentLater.some((text, i) => text !== wantLater[i])
          )
            expect({ name, stamp, run, sent, caughtUp, caughtUpFirst, sentLater }).toEqual({
              name,
              stamp,
              run,
              sent: want,
              caughtUp: want,
              caughtUpFirst: wantLater,
              sentLater: wantLater,
            });
          cases++;
        }
    expect(cases).toBe(payloads.length * stamps.length * (24 + 24 ** 2));
  });
});
