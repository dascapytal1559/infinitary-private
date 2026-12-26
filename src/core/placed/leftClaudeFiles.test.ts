import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { GOOGLE_DATA_KEPT, NOTICE_ACCEPTED } from "@shared/integrations";
import { RUNS_ON_THIS_MAC } from "@shared/repos";
import { outsideDataDeletedNote } from "@shared/savedOutsideData";
import type { WorkOrderRequest } from "@shared/work";
import { expect, it, vi } from "vitest";
import { startGoogleStandIn } from "../../../tests/helpers/googleStandIn";
import { allowIntegrationReads } from "../../../tests/helpers/integrationApprovals";
import {
  adoptHere,
  computerAccount,
  gitProject,
  placedWorldHooks,
  stops,
  world,
} from "../../../tests/helpers/placedWorld";
import {
  scriptedClaudeCleanup,
  scriptedClaudeWorld,
} from "../../../tests/helpers/scriptedClaudeContract";
import { DeviceOutOfReachError } from "../connection/connection";
import { crewmateSessionsDir } from "../paths";

/**
 * The fork owner's ask: "Deleting Google or X content also replaces those
 * words in the Claude conversation files a task left on a computer that runs
 * work when it moved off it." The Claude client keeps its transcript outside
 * the task's folder, and only that folder names it, so the words go before
 * the folder does. Each case runs over a real connection between a home and a
 * computer that runs work, with Claude's scripted client there.
 */

// Integration budget (docs/test-cohorts.md, "Budgets"): one or two moves over a real connection.
vi.setConfig({ testTimeout: 20_000 });

// As placedWorkingCopies.test.ts: git here runs at this run's own priority (tests/helpers/unclampedQos.ts).
vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

placedWorldHooks({ now: () => Date.now(), reset: () => vi.restoreAllMocks() });

const TASK = "t-lena";
const STARTED = "Looking for the invoice.";
const SUBJECT = "Invoice 2214 for the October shoot";
const NOTE = outsideDataDeletedNote(GOOGLE_DATA_KEPT.what);

/** A task whose Claude crewmate on the computer that runs work read the message Lena sent. */
async function readLena() {
  const google = await startGoogleStandIn();
  stops.push(() => google.close());
  const claude = await scriptedClaudeWorld();
  stops.push(scriptedClaudeCleanup);
  const config = join(claude.clientDir, "claude-config");
  // What this Mac holds of its project is what a move off a computer out of reach continues from.
  const project = await gitProject();
  const at = await world(() => project.forge(Buffer.from("")), {
    claude,
    claudeConfigDirs: () => [config],
    google: { base: google.base },
    runsHere: true,
    signedInTo: [computerAccount("acct_claude", "anthropic-claude")],
    served: [
      {
        accountId: "acct_claude",
        models: [{ provider: "anthropic-claude", id: "claude-opus-5-5" }],
      },
    ],
  });
  const home = at.home();
  const { integrations, outsideData } = home;
  if (!integrations || !outsideData) throw new Error("The home composes Google here.");
  await integrations.signIn("google", NOTICE_ACCEPTED);
  allowIntegrationReads(integrations);
  const { repo } = await adoptHere(home.repos, project.home);
  claude.answer({ text: STARTED });
  await at.start(TASK, "File Lena's invoice.", repo.id, "there");
  const idle = () => expect.poll(() => home.tasks.get(TASK)?.activity).toBe("idle");
  await idle();
  const id = google.deliver({
    from: "Lena Ortiz <lena@ortiz-studio.com>",
    subject: SUBJECT,
    text: "Hi Ada,\n\nPayment is due by Nov 4.\n\nThanks,\nLena",
  });
  const message = await integrations.call(
    { kind: "task", taskId: TASK },
    "Google",
    "read_message",
    { id },
    "Lena asked about her invoice.",
  );
  await home.supervisor.steer.steerCrewmate(TASK, message.text);

  const here = crewmateSessionsDir(home.paths, TASK);
  const projects = join(config, "projects");
  await expect.poll(() => holding(here, SUBJECT)).not.toEqual([]);
  await idle();
  await expect.poll(() => home.tasks.get(TASK)?.shape?.home_copy?.sha).toBeDefined();
  // The file the Claude client there keeps this conversation in, before any move opens another.
  const clients = `${home.tasks.get(TASK)?.sessionFile}.jsonl`;
  expect(holding(projects, SUBJECT)).toEqual([clients]);
  return {
    at,
    home,
    outsideData,
    idle,
    here,
    there: at.folders(TASK).sessions,
    /** Whether that file holds `text`. */
    clientHolds: (text: string) => holding(projects, text).includes(clients),
  };
}

/** Moves the task to the first mate's computer, `away` from what it holds while the other is out of reach. */
async function moveHome({ home, idle }: Awaited<ReturnType<typeof readLena>>, away: boolean) {
  const { moves } = home.supervisor;
  const asked = await moves.requestComputerMove(TASK, RUNS_ON_THIS_MAC, "captain", [], away);
  expect(asked.ok, JSON.stringify(asked)).toBe(true);
  await expect.poll(() => home.tasks.get(TASK)?.shape?.computer_move).toBeUndefined();
  expect(home.tasks.get(TASK)?.deviceId ?? RUNS_ON_THIS_MAC).toBe(RUNS_ON_THIS_MAC);
  await idle();
}

it("replaces what a task read in the Claude client's own file on the computer it moved off, and in the app's copy once deleted", async () => {
  const lena = await readLena();
  const { outsideData, here, there, clientHolds } = lena;

  await moveHome(lena, false);

  expect(existsSync(there)).toBe(false);
  expect(clientHolds(SUBJECT)).toBe(false);
  expect(clientHolds(NOTE)).toBe(true);
  expect(clientHolds(STARTED)).toBe(true);
  // Read a moment ago, so the app's own copy keeps it until it is due or deleted.
  expect(holding(here, SUBJECT)).not.toEqual([]);
  expect(await outsideData.deleteNow()).toEqual({ conversations: 1, waiting: 0 });
  expect(holding(here, SUBJECT)).toEqual([]);
});

/** An order to replace words that are not due yet: those a folder about to go would take out of reach. */
const replacesEveryWord = (channel: string, args: unknown) =>
  channel === "inf:session:delete-outside" &&
  (args as WorkOrderRequest<"inf:session:delete-outside">)[0].kinds.every(
    ({ until }) => until > Date.now(),
  );

it.each([
  [
    "while that computer cannot replace its words",
    {
      fails: replacesEveryWord,
      answer: async () => ({ status: "waiting", files: [] }),
      clientKeepsWords: true,
    },
  ],
  [
    "while the connection drops as its folder goes",
    {
      fails: (channel: string) => channel === "inf:session:remove",
      answer: async () => {
        throw new DeviceOutOfReachError();
      },
      clientKeepsWords: false,
    },
  ],
])(
  "keeps the folder of a copy left out of reach until its Claude file is clear, and every word of the app's own copy, %s",
  async (_when, { fails, answer, clientKeepsWords }) => {
    const lena = await readLena();
    const { at, home, here, there, clientHolds } = lena;
    await home.drop();
    await expect.poll(() => home.devices.inReach(at.deviceId)).toBe(false);
    await moveHome(lena, true);
    await home.supervisor.sessions.interruptCrewmate(TASK, "cancel");
    const ask = home.devices.ask.bind(home.devices);
    let failing = true;
    let failed = 0;
    vi.spyOn(home.devices, "ask").mockImplementation((async (deviceId, channel, args) => {
      if (!failing || !fails(channel, args)) return ask(deviceId, channel, args);
      failed += 1;
      return answer();
    }) as typeof ask);

    await home.listen();
    await expect.poll(() => failed).toBeGreaterThan(0);
    expect(existsSync(there)).toBe(true);
    expect(clientHolds(SUBJECT)).toBe(clientKeepsWords);

    failing = false;
    await home.drop();
    await home.listen();
    await expect
      .poll(() => home.tasks.get(TASK)?.shape?.away_copies?.[0]?.kept?.removed)
      .toBeDefined();
    expect(existsSync(there)).toBe(false);
    expect(clientHolds(SUBJECT)).toBe(false);
    expect(clientHolds(NOTE)).toBe(true);
    expect(holding(here, SUBJECT)).not.toEqual([]);
  },
);

/** The names of the files under `root` that hold `text`. */
function holding(root: string, text: string): string[] {
  if (!existsSync(root)) return [];
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .filter((entry) => readFileSync(join(entry.parentPath, entry.name), "utf8").includes(text))
    .map((entry) => entry.name);
}
