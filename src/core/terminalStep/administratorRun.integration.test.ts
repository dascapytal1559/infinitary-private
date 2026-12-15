import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { standInSudo } from "../../../tests/helpers/standInSudo";
import { runAsAdministrator } from "./administratorRun";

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
    expect(sudo.env()).not.toContain("Tr0ub4dor");
    expect(password.every((byte) => byte === 0)).toBe(true);
  });

  it("writes nothing where sudo asks for no password", async () => {
    const sudo = standInSudo("nopasswd", PASSWORD);
    const result = await runAsAdministrator(run("cat; echo switched"), Buffer.from(PASSWORD), {
      sudo: sudo.program,
    });
    expect(result).toEqual({ status: "ran", exit: 0, output: "switched" });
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

  it("says when sudo refuses the account", async () => {
    const sudo = standInSudo("not-admin", PASSWORD);
    const result = await runAsAdministrator(run("echo switched"), Buffer.from(PASSWORD), {
      sudo: sudo.program,
    });
    expect(result).toEqual({ status: "not-run", reason: "not-admin" });
  });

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
