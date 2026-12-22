import type { DeviceView } from "@shared/devices";
import {
  PROGRAM_UPDATES_CHANGE,
  type ProgramFact,
  type ProgramRunAnswer,
} from "@shared/programUpdates";
import { describe, expect, it } from "vitest";
import { ProgramUpdates } from "./programUpdates";

/**
 * The captain's ask: an update notice when any program the crew runs has a
 * newer release, and Update to run it, with INF-621's approved plan: every
 * computer's programs in one list, a computer too old for the request
 * saying to update Infinitary there first, and the update waiting on
 * Windows until that program's sessions end.
 */

const HOME_CLAUDE: ProgramFact = {
  program: "claude-code",
  path: "/Users/ada/.local/bin/claude",
  version: "2.1.351",
  minimum: "2.1.234",
  newest: "2.1.355",
};
const HOME_CODEX: ProgramFact = {
  program: "codex-cli",
  path: "/Users/ada/.codex/packages/standalone/current/bin/codex",
  version: "0.179.0",
  minimum: "0.143.0",
  newest: "0.179.0",
};
const BOX_AGY: ProgramFact = {
  program: "antigravity-cli",
  path: "C:\\Users\\Ada\\AppData\\Local\\agy\\bin\\agy.exe",
  version: "1.6.1",
  minimum: "1.5.1",
  newest: "1.6.2",
};

function device(id: string, name: string): DeviceView {
  return { id, name, kind: "work", inReach: true, pairedAt: 1, lastSeenAt: 1 } as DeviceView;
}

function hub(options: {
  homeRun?: (path: string) => Promise<ProgramRunAnswer>;
  boxRun?: () => Promise<ProgramRunAnswer>;
  homeFacts?: () => Promise<ProgramFact[]>;
  devices?: () => DeviceView[];
}) {
  const asked: string[] = [];
  const pending: (() => void)[] = [];
  const updates = new ProgramUpdates({
    local: {
      facts: options.homeFacts ?? (async () => [HOME_CLAUDE, HOME_CODEX]),
      run: async (_program, path) => (options.homeRun ?? (async () => ({ ok: true })))(path),
    },
    homeName: () => "Studio",
    devices: options.devices ?? (() => [device("box", "Windows Box"), device("old", "Old Mac")]),
    work: {
      inReach: () => true,
      version: (id) => ({
        app: "0.8.20",
        contract: "16.0.0",
        takesWork: true,
        changes: id === "box" ? [PROGRAM_UPDATES_CHANGE] : [],
      }),
      ask: async (id, channel) => {
        asked.push(`${id} ${channel}`);
        if (channel === "inf:program-update:facts") return { programs: [BOX_AGY] };
        return (options.boxRun ?? (async () => ({ ok: true, version: "1.6.2" })))();
      },
    },
    later: (run) => {
      pending.push(run);
      return () => {};
    },
  });
  return { updates, asked, pending };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("ProgramUpdates", () => {
  it("lists every computer's programs, offers each newer release, and names a computer too old to ask", async () => {
    const { updates } = hub({});
    const view = await updates.status();
    expect(view.computers).toEqual([
      {
        deviceId: null,
        name: "Studio",
        programs: [
          {
            program: "claude-code",
            name: "Claude Code",
            version: "2.1.351",
            newest: "2.1.355",
            minimum: "2.1.234",
            offered: true,
          },
          {
            program: "codex-cli",
            name: "Codex CLI",
            version: "0.179.0",
            newest: "0.179.0",
            minimum: "0.143.0",
            offered: false,
          },
        ],
      },
      {
        deviceId: "box",
        name: "Windows Box",
        programs: [
          {
            program: "antigravity-cli",
            name: "Antigravity CLI",
            version: "1.6.1",
            newest: "1.6.2",
            minimum: "1.5.1",
            offered: true,
          },
        ],
      },
      { deviceId: "old", name: "Old Mac", needsInfinitary: true, programs: [] },
    ]);
  });

  // A computer that joined while the first mate's own programs were still being read was left out of the next
  // answer, so the desktop's notice counted 2 updates where there were 3 until its next read a minute later.
  it("lists a computer that came in reach while another computer's programs were being read", async () => {
    let homeRead = () => {};
    const reading = new Promise<void>((resolve) => {
      homeRead = resolve;
    });
    const listed: DeviceView[] = [];
    const { updates } = hub({
      devices: () => listed,
      homeFacts: async () => {
        await reading;
        return [HOME_CLAUDE, HOME_CODEX];
      },
    });
    const before = updates.status();
    listed.push(device("box", "Windows Box"));
    const after = updates.status();
    homeRead();
    await before;
    expect((await after).computers.map((computer) => computer.name)).toEqual([
      "Studio",
      "Windows Box",
    ]);
  });

  it("runs each offered update where it is installed and shows the version it left", async () => {
    const homePaths: string[] = [];
    const { updates, asked } = hub({
      homeRun: async (path) => {
        homePaths.push(path);
        return { ok: true, version: "2.1.355" };
      },
    });
    await updates.status();
    const started = updates.update({ computers: [{ deviceId: null }, { deviceId: "box" }] });
    expect(started.computers[0]?.programs[0]?.step).toBe("updating");
    await settle();
    const view = updates.view();
    expect(homePaths).toEqual([HOME_CLAUDE.path]);
    expect(asked).toContain("box inf:program-update:run");
    expect(view.computers[0]?.programs[0]).toMatchObject({
      version: "2.1.355",
      offered: false,
      step: "updated",
    });
    expect(view.computers[1]?.programs[0]).toMatchObject({
      version: "1.6.2",
      offered: false,
      step: "updated",
    });
  });

  it("does not offer the same release again after an updater that left the version unchanged", async () => {
    const { updates } = hub({ homeRun: async () => ({ ok: true, version: "2.1.351" }) });
    await updates.status();
    updates.update({ computers: [{ deviceId: null, programs: ["claude-code"] }] });
    await settle();
    expect(updates.view().computers[0]?.programs[0]).toMatchObject({
      version: "2.1.351",
      offered: false,
      step: "updated",
    });
  });

  it("waits while Windows keeps the program in use, then asks again", async () => {
    const answers: ProgramRunAnswer[] = [
      { ok: false, refused: "in-use" },
      { ok: true, version: "1.6.2" },
    ];
    const { updates, pending } = hub({ boxRun: async () => answers.shift() ?? { ok: true } });
    await updates.status();
    updates.update({ computers: [{ deviceId: "box" }] });
    await settle();
    expect(updates.view().computers[1]?.programs[0]).toMatchObject({ step: "waiting" });
    expect(pending).toHaveLength(1);
    pending[0]?.();
    await settle();
    expect(updates.view().computers[1]?.programs[0]).toMatchObject({
      version: "1.6.2",
      step: "updated",
    });
  });
});
