import { PASSWORD_STEP_OP, TERMINAL_STEP_OP } from "@shared/terminalStep";
import { describe, expect, it } from "vitest";
import { terminalReadsOf, terminalStepFor } from "./terminalStepCompatibility";

// INF-197's approved plan, part 3 (src/shared/contract-changes/administrator-step.md): an Android
// phone whose hello lists `administrator-step` draws the password field, so the home leaves
// Run with password on its cards; a phone that does not list it gets none.

const card = {
  id: "card-xcode",
  actions: [
    { id: "defer", label: "Not now" },
    {
      id: "password",
      label: "Run with password",
      effect: {
        kind: "host",
        op: PASSWORD_STEP_OP,
        arg: JSON.stringify({
          task: "task-1",
          generation: 1,
          pass: "0b0f6f0e-6f0a-4a55-9c38-0d6f6a3c1f52",
          computers: [{ id: "this-mac", name: "Studio" }],
        }),
      },
    },
    {
      id: "run-in-terminal",
      label: "Run in Terminal",
      effect: {
        kind: "host",
        op: TERMINAL_STEP_OP,
        arg: JSON.stringify({ task: "task-1", generation: 1, on: ["this-mac"] }),
      },
    },
  ],
};
const ids = (value: unknown) =>
  (value as (typeof card)[]).flatMap((entry) => entry.actions.map((action) => action.id));

const read = (client: Parameters<typeof terminalReadsOf>[0]) =>
  ids(terminalStepFor([card], terminalReadsOf(client, false)));

const phone = { id: "pixel", kind: "view" } as const;
const listed = ["terminal-step", "administrator-step"];
// What the Android app's hello lists of these (`PhoneSession.HELLO_CHANGES`): it has no terminal step.
const androidListed = ["administrator-step"];

describe("Run with password as each phone reads it", () => {
  it("keeps the password button for an Android phone that lists the change, and never Run in Terminal", () => {
    expect(
      read({ device: phone, changes: androidListed, phone: true, helloSystem: "android" }),
    ).toEqual(["defer", "password"]);
  });

  it("drops it for a phone that does not list the change", () => {
    expect(
      read({ device: phone, changes: ["terminal-step"], phone: true, helloSystem: "android" }),
    ).toEqual(["defer"]);
  });

  // Another computer's window has Run over SSH for a step that names the first mate's computer, as
  // this card's does (docs/required-actions.md, "Run with password").
  it("keeps it for a Mac view on the first mate's computer and drops it for one on another computer or on Windows", () => {
    const view = (helloSystem: "macos" | "windows", onThisMac: boolean) =>
      read({ device: { id: "mac-2", onThisMac }, changes: listed, helloSystem });
    expect({
      macHere: view("macos", true),
      macElsewhere: view("macos", false),
      windowsHere: view("windows", true),
    }).toEqual({
      macHere: ["defer", "password", "run-in-terminal"],
      macElsewhere: ["defer"],
      windowsHere: ["defer", "run-in-terminal"],
    });
  });
  // INF-199: the iPhone and iPad read the password button by the same rule as Android, whatever
  // system a paired computer or the phone's own hello names.
  it("keeps the password button for an iPhone or iPad that lists the change, and drops it when it does not", () => {
    const listing = (helloSystem: "ios" | "android", changes: string[]) =>
      read({ device: phone, changes, phone: true, helloSystem });
    expect([
      listing("ios", androidListed),
      listing("ios", listed),
      listing("ios", ["terminal-step"]),
      listing("android", androidListed),
    ]).toEqual([["defer", "password"], ["defer", "password"], ["defer"], ["defer", "password"]]);
  });
});
