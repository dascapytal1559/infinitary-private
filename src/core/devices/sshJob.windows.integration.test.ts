import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { runSsh, SSH_FAILED, systemSshTool } from "./ssh";

/**
 * An SSH proxy that gets stuck on a real Windows computer (docs/devices.md,
 * "Your yes on the check line"): the program that started the proxy's own
 * program has ended, so Windows' `taskkill /T`, which walks from parent to
 * child, never reaches it, and only the job ssh leads does. It runs only on
 * Windows, in the Windows check's tests job (.github/workflows/windows.yml).
 */
describe.runIf(process.platform === "win32")("an ssh whose proxy left a program running", () => {
  /** Windows' own ssh through a proxy that never answers, and the number of the program it left. */
  function stuckProxy() {
    const dir = scratchDir("infinitary-stuck-proxy-");
    const file = (name: string) => join(dir, name);
    // Each part is a command file, since Node hangs as it starts on the pipe Windows' ssh gives a
    // proxy. The program ends by itself after a minute, should a stop miss it.
    writeFileSync(
      file("program.cjs"),
      `require("node:fs").writeFileSync(${JSON.stringify(file("pid"))}, String(process.pid));
setTimeout(() => {}, 60_000);
`,
    );
    const lines = (name: string, ...each: string[]) =>
      writeFileSync(file(name), ["@echo off", ...each, ""].join("\r\n"));
    lines(
      "between.cmd",
      `start "" /b "${process.execPath}" "${file("program.cjs")}" < NUL > NUL 2> NUL`,
    );
    lines(
      "proxy.cmd",
      `"%ComSpec%" /c "${file("between.cmd")}" < NUL`,
      "ping -n 60 127.0.0.1 < NUL > NUL",
    );
    return {
      ssh: {
        program: systemSshTool("ssh"),
        args: ["-F", "none", "-o", `ProxyCommand=${process.env.ComSpec} /c "${file("proxy.cmd")}"`],
      },
      program: () => (existsSync(file("pid")) ? Number(readFileSync(file("pid"), "utf8")) : 0),
    };
  }

  function runs(pid: number): boolean {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  }

  it.each([
    { stops: "its time limit passes", timeoutMs: 10_000, answers: { stopped: "timeout" } },
    { stops: "remote access is turned off", timeoutMs: 60_000, answers: { code: SSH_FAILED } },
  ])("ends that program when $stops", { timeout: 60_000 }, async ({ timeoutMs, answers }) => {
    const { ssh, program } = stuckProxy();
    const access = new AbortController();
    const signIn = runSsh({
      ssh: { ...ssh, remoteAccessSignal: () => access.signal },
      address: "sam@behind-a-proxy.invalid",
      command: ["true"],
      timeoutMs,
    });
    await expect.poll(program, { timeout: 9_000 }).toBeGreaterThan(0);
    const pid = program();
    expect(runs(pid)).toBe(true);
    if (!("stopped" in answers)) access.abort();
    expect(await signIn).toMatchObject(answers);
    await expect.poll(() => runs(pid), { timeout: 10_000 }).toBe(false);
  });
});
