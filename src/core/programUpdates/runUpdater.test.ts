import { describe, expect, it } from "vitest";
import type { InstalledProgram } from "./programsHere";
import { listsImage, runProgramUpdate } from "./runUpdater";

/**
 * The captain's ask: "we can click update directly ... to update the
 * underlying harnesses", which INF-621's approved plan has run as each
 * checked copy's own updater, waiting on Windows until that program's
 * sessions end.
 *
 * `tasklist /FI "IMAGENAME eq claude.exe" /FO CSV /NH` prints a row per
 * running copy, or its INFO line when none runs.
 */
const RUNNING = '"claude.exe","14872","Console","1","245,120 K"\r\n';
const NONE_RUNNING = "INFO: No tasks are running which match the specified criteria.\r\n";

const PATH = "C:\\Users\\Ada Lovelace\\.local\\bin\\claude.exe";

function copies(versions: string[]) {
  const reads: string[] = [];
  return {
    reads,
    installed: async (): Promise<InstalledProgram> => {
      const version = versions[Math.min(reads.length, versions.length - 1)] ?? "";
      reads.push(version);
      return { program: "claude-code", path: PATH, version, minimum: "2.1.234" };
    },
  };
}

describe("runProgramUpdate", () => {
  it("waits on Windows while a copy of the program runs, and runs its updater once none does", async () => {
    const ran: string[][] = [];
    const run = async (path: string, args: string[]) => {
      ran.push([path, ...args]);
      return { code: 0, output: "Successfully updated from 2.1.351 to version 2.1.355\n" };
    };
    const busy = await runProgramUpdate("claude-code", PATH, {
      platform: "win32",
      env: {},
      installed: copies(["2.1.351"]).installed,
      tasklist: async () => RUNNING,
      run,
    });
    expect(busy).toEqual({ ok: false, refused: "in-use" });
    expect(ran).toEqual([]);

    const free = await runProgramUpdate("claude-code", PATH, {
      platform: "win32",
      env: {},
      installed: copies(["2.1.351", "2.1.355"]).installed,
      tasklist: async () => NONE_RUNNING,
      run,
    });
    expect(free).toEqual({ ok: true, version: "2.1.355" });
    expect(ran).toEqual([[PATH, "update"]]);
  });

  it("runs nothing when the copy the crew runs is no longer the one asked for", async () => {
    const ran: string[] = [];
    const answer = await runProgramUpdate("claude-code", "/usr/local/bin/claude", {
      platform: "darwin",
      env: {},
      installed: copies(["2.1.351"]).installed,
      run: async (path) => {
        ran.push(path);
        return { code: 0, output: "" };
      },
    });
    expect(answer).toEqual({ ok: false, refused: "moved" });
    expect(ran).toEqual([]);
  });

  it("answers a failed updater with the end of what it printed", async () => {
    const answer = await runProgramUpdate("claude-code", PATH, {
      platform: "darwin",
      env: {},
      installed: copies(["2.1.351"]).installed,
      run: async () => ({
        code: 1,
        output:
          "Checking for updates...\nError: EACCES: permission denied, open '/usr/local/lib'\n",
      }),
    });
    expect(answer).toEqual({
      ok: false,
      refused: "failed",
      output: "Checking for updates...\nError: EACCES: permission denied, open '/usr/local/lib'",
    });
  });
});

describe("listsImage", () => {
  it("finds a running copy by its image name, whatever its case", () => {
    expect(listsImage(RUNNING, "claude.exe")).toBe(true);
    expect(listsImage('"Claude.EXE","14872","Console","1","245,120 K"', "claude.exe")).toBe(true);
    expect(listsImage(NONE_RUNNING, "claude.exe")).toBe(false);
    expect(listsImage('"claude.exe.bak","1","Console","1","1 K"', "claude.exe")).toBe(false);
  });
});
