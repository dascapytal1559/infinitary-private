import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { standInSudo } from "../../../tests/helpers/standInSudo";
import { hostEnv } from "../hostEnv";
import { runAsAdministrator, takeAdministratorOrder } from "./administratorRun";

// The captain's ask that a password typed on a card be entered securely (docs/required-actions.md,
// "Run with password"): sudo alone reads it, once, at its own prompt, and leaves no ticket. The
// real program is the live proof's.

const PASSWORD = "Tr0ub4dor&3 $HOME 'staple'";

const run = (command: string) => ({
  runId: "run-1",
  task: "task-1",
  generation: 1,
  title: "Set up Xcode",
  command,
});

describe("an administrator step run with a typed password", () => {
  it("writes the password at sudo's prompt alone and closes the input before the command reads it", async () => {
    const sudo = standInSudo("asks", PASSWORD);
    const password = Buffer.from(PASSWORD);
    const result = await runAsAdministrator(run("cat; echo switched; exit 3"), password, {
      sudo: sudo.program,
    });
    expect(result).toEqual({ status: "ran", exit: 3, output: "switched" });
    expect(sudo.argv().split("\n").slice(0, 2)).toEqual(["-k", "-S"]);
    expect(sudo.argv()).not.toContain("Tr0ub4dor");
    expect(sudo.environmentHeld()).toBe(false);
    expect(password.every((byte) => byte === 0)).toBe(true);
  });

  it("gives the command none of a password pasted with a second line", async () => {
    const sudo = standInSudo("asks", PASSWORD);
    const result = await runAsAdministrator(
      run("cat; echo switched"),
      Buffer.from(`${PASSWORD}\nleftover`),
      { sudo: sudo.program },
    );
    expect(result).toEqual({ status: "ran", exit: 0, output: "switched" });
  });

  // The deadline is the only bound on a run: neither a command that ignores its
  // signal nor a program it left behind may hold the step past it.
  it("is unknown past its limit though the command ignores the signal", async () => {
    const sudo = standInSudo("nopasswd", PASSWORD);
    const started = Date.now();
    const result = await runAsAdministrator(run("trap '' TERM; sleep 8"), Buffer.from("x"), {
      sudo: sudo.program,
      limitMs: 300,
      letGoMs: 300,
    });
    expect(result).toEqual({ status: "unknown" });
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it("reports the exit of a command that left a program holding its output", async () => {
    const sudo = standInSudo("nopasswd", PASSWORD);
    const started = Date.now();
    const result = await runAsAdministrator(run("sleep 8 & echo done"), Buffer.from("x"), {
      sudo: sudo.program,
      letGoMs: 300,
    });
    expect(result).toEqual({ status: "ran", exit: 0, output: "done" });
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it("runs nothing as root in a checkout at another version or with edits", async () => {
    const sudo = standInSudo("asks", PASSWORD);
    const folder = scratchDir("infinitary-pinned-");
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: folder, env: hostEnv() }).toString().trim();
    git("init", "--quiet");
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "--allow-empty", "-qm", "one");
    const head = git("rev-parse", "HEAD");
    const at = (version: string) =>
      runAsAdministrator({ ...run("echo switched"), folder, version }, Buffer.from(PASSWORD), {
        sudo: sudo.program,
      });
    expect(await at("a".repeat(40))).toEqual({
      status: "not-run",
      reason: "folder-version",
      head,
    });
    writeFileSync(join(folder, "edited"), "changed");
    expect(await at(head)).toEqual({ status: "not-run", reason: "folder-edits" });
    expect(sudo.argv()).toBe("");
  });

  // A git that exited can still leave a helper holding its output.
  it.each([
    ["is still running", "exec sleep 8"],
    ["left a program holding its output", 'sleep 8 & echo $! > "$0.left"'],
  ])("starts no sudo when the folder's git %s past the limit", async (_, script) => {
    const sudo = standInSudo("asks", PASSWORD);
    const git = join(sudo.root, "git");
    writeFileSync(git, `#!/bin/sh\n${script}\n`, { mode: 0o700 });
    const password = Buffer.from(PASSWORD);
    const started = Date.now();
    const result = await runAsAdministrator(
      { ...run("echo switched"), folder: sudo.root, version: "a".repeat(40) },
      password,
      { sudo: sudo.program, git, limitMs: 2_000 },
    );
    if (existsSync(`${git}.left`)) process.kill(Number(readFileSync(`${git}.left`, "utf8")));
    expect(result).toEqual({ status: "not-run", reason: "sudo-failed" });
    expect(Date.now() - started).toBeLessThan(6_000);
    expect(sudo.argv()).toBe("");
    expect(password.every((byte) => byte === 0)).toBe(true);
  });

  // The home link holds an order's arguments until it answers, so the worker
  // lets go of the password in them before the command ends.
  it("leaves no password in the order's arguments while the command runs", async () => {
    const sudo = standInSudo("asks", PASSWORD);
    const args = [{ ...run("sleep 1; echo switched"), password: PASSWORD }];
    const order = takeAdministratorOrder(args);
    const pending = runAsAdministrator(order.run, order.password, { sudo: sudo.program });
    expect(args).toEqual([]);
    expect(await pending).toEqual({ status: "ran", exit: 0, output: "switched" });
  });

  it("writes nothing where sudo asks for no password", async () => {
    const sudo = standInSudo("nopasswd-watched", PASSWORD);
    const result = await runAsAdministrator(run("cat; echo switched"), Buffer.from(PASSWORD), {
      sudo: sudo.program,
    });
    expect(result).toEqual({ status: "ran", exit: 0, output: "switched" });
    expect(sudo.inputReceived()).toBe(false);
  });

  it("runs nothing on a wrong password", async () => {
    const sudo = standInSudo("asks", PASSWORD);
    const ran = join(sudo.root, "ran");
    const result = await runAsAdministrator(run(`touch '${ran}'`), Buffer.from("letmein"), {
      sudo: sudo.program,
    });
    expect(result).toEqual({ status: "not-run", reason: "wrong-password" });
    expect(existsSync(ran)).toBe(false);
  });

  // Both sudos a Linux computer may have: sudo 1.9's refusal and sudo-rs's.
  it.each(["not-admin", "not-admin-sudo-rs"] as const)(
    "says when sudo refuses the account (%s)",
    async (policy) => {
      const sudo = standInSudo(policy, PASSWORD);
      const result = await runAsAdministrator(run("echo switched"), Buffer.from(PASSWORD), {
        sudo: sudo.program,
      });
      expect(result).toEqual({ status: "not-run", reason: "not-admin" });
    },
  );

  it("never starts sudo for a folder that is not there", async () => {
    const sudo = standInSudo("asks", PASSWORD);
    const password = Buffer.from(PASSWORD);
    const result = await runAsAdministrator(
      { ...run("echo switched"), folder: join(sudo.root, "gone") },
      password,
      { sudo: sudo.program },
    );
    expect(result).toEqual({ status: "not-run", reason: "folder-missing" });
    expect(sudo.argv()).toBe("");
    expect(password.every((byte) => byte === 0)).toBe(true);
  });
});
