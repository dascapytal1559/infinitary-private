import { appendFileSync, chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, it, vi } from "vitest";
import { packSession } from "../../../tests/helpers/packedSession";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { appPathsFor, crewmateSessionsDir } from "../paths";
import { CardStore } from "../storage/cardStore";
import { openInMemoryDatabase } from "../storage/db";
import { DecisionStore } from "../storage/decisionStore";
import { RepoRegistry } from "../workspace/repoRegistry";
import { startHomeCrewRecords } from "./homeCrewRecords";
import { startHomeTaskProtocol } from "./homeTaskProtocol";
import { seedTask } from "./seedTask";
import { TaskService } from "./taskService";

// What a close reads ahead (docs/task-record.md, "A finished task's time,
// kept"): its crewmate's sessions, then the whole read of its time, each on a
// turn apart from the close's own save (INF-17250).

const T0 = Date.parse("2026-11-02T17:00:00.000Z");
const line = (seconds: number, role: "user" | "assistant", text: string) =>
  `${JSON.stringify({
    type: "message",
    timestamp: new Date(T0 + seconds * 1000).toISOString(),
    message: { role, content: [{ type: "text", text }] },
  })}\n`;

function home() {
  const root = scratchDir("infinitary-time-ahead-");
  const paths = appPathsFor(root);
  const db = openInMemoryDatabase();
  const tasks = new TaskService({ db, now: () => T0 + 600_000 });
  const repos = new RepoRegistry(db, join(root, "fleet"));
  const cardStore = new CardStore(db);
  const crewRecords = startHomeCrewRecords({
    paths,
    vault: { backendIdOf: () => "pi" } as never,
    tasks,
    cards: cardStore,
    modelLabel: () => undefined,
  });
  const ran: string[] = [];
  const { taskProtocol, taskReads } = startHomeTaskProtocol({
    tasks,
    paths,
    repos,
    cardStore,
    crewRecords,
    ledger: new DecisionStore(db),
    settings: { getRoutingSettings: () => ({ pins: [] }) } as never,
    recordReader: undefined,
    modelLabel: () => undefined,
    step: (name, run) => {
      // The task the test adds sets off a board update, whose steps come due on their own timers.
      if (name === "close-ahead") ran.push(name);
      return run();
    },
    ownTurn: async () => {
      ran.push("own turn");
    },
    broadcastEvent: () => {},
    emit: () => {},
  });
  seedTask(tasks, { id: "harbour", title: "Chart the harbour", status: "idle", createdAt: T0 });
  const dir = crewmateSessionsDir(paths, "harbour");
  mkdirSync(dir, { recursive: true });
  const session = join(dir, "2026-11-02T17-00-00-000Z_pi-harbour.jsonl");
  writeFileSync(
    session,
    `${JSON.stringify({ type: "session", version: 3, id: "pi-harbour", cwd: "/work" })}\n${line(0, "user", "Chart it.")}${line(120, "assistant", "Charted.")}`,
  );
  const working = () => {
    const record = tasks.get("harbour");
    if (!record) throw new Error("the task is gone");
    return taskReads.taskTime(record).lanes.find((lane) => lane.lane === "working")?.totalMs;
  };
  return { tasks, taskProtocol, ran, session, working, stop: () => taskProtocol.dispose() };
}

it("reads a close's whole time ahead on a turn of its own, again only once the session grew", async () => {
  const { tasks, ran, session, working, stop } = home();
  await tasks.readAheadOfClose("harbour");
  expect(ran).toEqual(["own turn", "close-ahead", "own turn"]);
  expect(tasks.readAheadOfClose("harbour")).toBeUndefined();

  appendFileSync(session, line(180, "assistant", "And checked."));
  await tasks.readAheadOfClose("harbour");
  expect(ran.filter((name) => name === "close-ahead")).toHaveLength(2);
  expect(working()).toBe(180_000);
  stop();
});

// INF-1547: a day after the close the session stands compressed, and the task's time still counts it.
it("reads the time ahead of a task whose session is kept compressed", async () => {
  const { tasks, session, working, stop } = home();
  packSession(session);
  const reading = tasks.readAheadOfClose("harbour");
  // The turn that asks decompresses nothing.
  expect(existsSync(session)).toBe(false);
  await reading;
  expect(existsSync(session)).toBe(true);
  expect(working()).toBe(120_000);
  stop();
});

// INF-1547: a close looks for a compressed session first, and a folder it cannot look in never keeps a task open.
it("leaves the read to the close when the task's sessions cannot be looked at", () => {
  const { tasks, session, stop } = home();
  const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
  chmodSync(dirname(session), 0o000);
  try {
    expect(tasks.readAheadOfClose("harbour")).toBeUndefined();
    expect(warned).toHaveBeenCalledOnce();
  } finally {
    chmodSync(dirname(session), 0o700);
    warned.mockRestore();
    stop();
  }
});

it("has a compressed session's plain file back before the Crewmate tab's read begins", async () => {
  const { taskProtocol, session, stop } = home();
  packSession(session);
  // A paired window names the task, and a folder that is no task's stays as it is.
  expect(await taskProtocol.ofConversation("./harbour", () => existsSync(session))).toBe(false);
  expect(await taskProtocol.ofConversation("harbour", () => existsSync(session))).toBe(true);
  stop();
});
