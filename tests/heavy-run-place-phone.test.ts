import { existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { heavyRunWords, oneRunMostMib, phoneRunNeeds } from "../scripts/heavy-run-place";
import { computerLines, declared, start } from "./helpers/heavyRunLine";
import { scratchDir } from "./helpers/scratchDirs";

/**
 * INF-1621 piece 3 (INF-1664): a local `pnpm test:phone` gate declares its
 * needs in the load line of the computer it runs on before it builds
 * anything, and a gate stopped while it waits leaves the line. The gate needs
 * Xcode on a Mac (scripts/test-phone.ts), so this case is apart from the
 * other heavy runs' (`heavy-run-place.test.ts`, which Linux runs) and its file
 * is on the Mac lane's list (scripts/mac-unit-tests.ts).
 * Fixture: the real task channel, command processes and native wrappers over
 * a disposable line with no reading, so the gate never leaves the line's wait.
 * The gate names how many simulated devices it runs at once: left out, it
 * runs one, whatever the Mac (the captain: "one simulator per Mac to match
 * upstreams"), and asks one simulator's needs.
 * HOS-113: 10.5 GiB of a killed gate's simulators and scratch waited behind
 * that line, so the gate removes them before it asks. A stand-in `xcrun`
 * answers a simulator list read on the Mac mini and records each command, so
 * no simulator of this Mac's own is touched.
 * Failure: a gate that skips the line, declares other needs than the
 * simulated devices it runs, starts building before admission, waits with a
 * killed gate's leftovers still there, or keeps its place after its group is
 * stopped fails here.
 */
// The line looks for ended groups on its two-second cadence; the budget
// covers that boundary and the channel's start.
vi.setConfig({ testTimeout: 25_000 });

/** The one gate simulator in tests/fixtures/phone-leftovers/simctl-devices.json. */
const LEFT_SIMULATOR = "32ADB0DE-C4F5-4E4E-8A90-37952DA9B29B";

/** What a killed gate left, and the environment that shows only it to the next gate. */
function killedGate(env: NodeJS.ProcessEnv) {
  const root = scratchDir("infinitary-heavy-phone-leftovers-");
  const [bin, temp, devices] = ["bin", "tmp", "devices"].map((name) => join(root, name)) as [
    string,
    string,
    string,
  ];
  const [scratch, simulator] = [
    join(temp, "infinitary-native-0UfcM9"),
    join(devices, LEFT_SIMULATOR),
  ];
  for (const folder of [bin, scratch, simulator]) mkdirSync(folder, { recursive: true });
  // APFS moves a birth time back to an earlier modification time, so both came into being before any gate that
  // really runs on this Mac.
  const made = new Date("2026-10-27T18:00:00Z");
  for (const folder of [scratch, simulator]) utimesSync(folder, made, made);
  const listing = readFileSync(
    join(__dirname, "fixtures", "phone-leftovers", "simctl-devices.json"),
    "utf8",
  ).replaceAll("/Users/captain/Library/Developer/CoreSimulator/Devices", devices);
  writeFileSync(join(root, "devices.json"), listing);
  writeFileSync(join(root, "commands.log"), "");
  writeFileSync(
    join(bin, "xcrun"),
    `#!/bin/sh\necho "$*" >> "${root}/commands.log"\n[ "$2" != list ] || cat "${root}/devices.json"\n`,
    { mode: 0o755 },
  );
  return {
    scratch,
    commands: () => readFileSync(join(root, "commands.log"), "utf8").split("\n").filter(Boolean),
    env: { ...env, PATH: [bin, env.PATH].join(delimiter), TMPDIR: temp },
  };
}

describe.runIf(process.platform === "darwin")(
  "a local heavy run in this computer's load line",
  () => {
    const computerLine = computerLines();

    it("a local phone gate clears a killed gate's leftovers, asks with its declared needs before it builds anything, and leaves the line when stopped while it waits", async () => {
      const { shell, runs } = await computerLine();
      const evidence = scratchDir("infinitary-heavy-phone-evidence-");
      // The iPhone and the iPad, one simulated device each at once.
      const simulators = 2;
      const needs = phoneRunNeeds(simulators);
      const killed = killedGate(shell("phone"));
      // A shell's job: the gate leads a process group of its own.
      const gate = start(
        process.execPath,
        [
          "scripts/test-phone.ts",
          "--both",
          "--simulators",
          `${simulators}`,
          "--evidence",
          evidence,
        ],
        { ...killed.env, INFINITARY_CHECKS: "local" },
        true,
      );
      const group = -(gate.child.pid as number);
      try {
        await expect
          .poll(runs)
          .toEqual([{ taskId: "phone", state: "waiting", demand: declared("phone", needs) }]);
        expect(killed.commands()).toEqual([
          "simctl list devices -j",
          `simctl delete ${LEFT_SIMULATOR}`,
        ]);
        expect(existsSync(killed.scratch)).toBe(false);
        // The whole group stops with no chance to close its place, as when the app quits.
        process.kill(group, "SIGKILL");
        await gate.exited;
        await expect.poll(runs).toEqual([]);
        expect(gate.output()).toContain(heavyRunWords.asking("phone", needs));
        expect(gate.output()).not.toContain("xcodebuild");
      } finally {
        try {
          process.kill(group, "SIGKILL");
        } catch {}
      }
    });

    // The captain on INF-758: "We want one simulator per Mac to match upstreams." A gate of the iPhone and the iPad
    // that names no count asks for one simulator, measured on a 16-core, 64 GiB Mac at 15.0 GiB at the 90th
    // percentile of the line's readings, and not for as many as the Mac's processors and memory would hold; a Mac
    // whose line gives one run less memory than that gets its most instead.
    it("a local phone gate that names no simulator count asks the line for one simulator's needs", async () => {
      const { shell, runs } = await computerLine();
      const evidence = scratchDir("infinitary-heavy-phone-evidence-");
      const killed = killedGate(shell("phone"));
      const gate = start(
        process.execPath,
        ["scripts/test-phone.ts", "--both", "--evidence", evidence],
        { ...killed.env, INFINITARY_CHECKS: "local" },
        true,
      );
      const group = -(gate.child.pid as number);
      try {
        await expect.poll(runs).toEqual([
          {
            taskId: "phone",
            state: "waiting",
            demand: declared("phone", {
              processors: 4,
              memoryMib: Math.min(16_384, oneRunMostMib()),
            }),
          },
        ]);
      } finally {
        try {
          process.kill(group, "SIGKILL");
        } catch {}
      }
      await gate.exited;
      await expect.poll(runs).toEqual([]);
    });
  },
);
