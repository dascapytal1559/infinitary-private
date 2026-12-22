import { describe, expect, it } from "vitest";
import { SHELL_LOOKUP_RETRY_MS } from "../claude/claudeCli";
import { guardedShellLookup } from "./programsHere";

/**
 * INF-623's review: the programs' facts are read every few minutes on every
 * computer, so finding Codex there must not start the person's login shell
 * on each read, as Claude's lookup (`primeClaudeExecutable`) already avoids.
 */
describe("guardedShellLookup", () => {
  const env = { PATH: "/usr/bin:/bin", SHELL: "/bin/zsh" };

  function counted(answer: string | undefined) {
    const asked: string[] = [];
    return {
      asked,
      lookup: async (name: string) => {
        asked.push(name);
        return answer;
      },
    };
  }

  it("asks the shell again for a missing program only once Claude's retry wait has passed", async () => {
    const shell = counted(undefined);
    let clock = 1_800_000_000_000;
    const find = guardedShellLookup("codex", {
      lookup: shell.lookup,
      now: () => clock,
      platform: () => "darwin",
      settingsNamed: () => false,
    });

    expect(await find(env)).toBeUndefined();
    clock += SHELL_LOOKUP_RETRY_MS - 1;
    expect(await find(env)).toBeUndefined();
    expect(shell.asked).toEqual(["codex"]);
    clock += 1;
    await find(env);
    expect(shell.asked).toEqual(["codex", "codex"]);
  });

  it("keeps a program the shell found while it stays executable", async () => {
    // Node's own binary stands for a Codex the login shell's PATH holds: a real executable file.
    const shell = counted(process.execPath);
    const find = guardedShellLookup("codex", {
      lookup: shell.lookup,
      platform: () => "darwin",
      settingsNamed: () => false,
    });

    expect(await find(env)).toBe(process.execPath);
    expect(await find(env)).toBe(process.execPath);
    expect(shell.asked).toEqual(["codex"]);
  });

  it("asks no shell on Windows or in a run whose settings named the folders", async () => {
    const shell = counted(process.execPath);
    const onWindows = guardedShellLookup("codex", {
      lookup: shell.lookup,
      platform: () => "win32",
      settingsNamed: () => false,
    });
    const named = guardedShellLookup("codex", {
      lookup: shell.lookup,
      platform: () => "darwin",
      settingsNamed: () => true,
    });

    expect(await onWindows(env)).toBeUndefined();
    expect(await named(env)).toBeUndefined();
    expect(shell.asked).toEqual([]);
  });
});
