import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { promisify } from "node:util";
import {
  type AdministratorStepResult,
  outputTail,
  TERMINAL_OUTPUT_CHARS,
  type TerminalStepRun,
} from "@shared/terminalStep";
import {
  SUDO_PROMPT,
  SUDO_PROMPT_ARGUMENT,
  sudoRejected,
  writeSecret,
} from "../devices/ubuntuPackage";
import { NOT_A_SUDOER } from "../helper/packageInstall";
import { hostEnv } from "../hostEnv";
import { refuseUnprintable } from "./wrapper";

/**
 * An administrator step run with the password typed on its card
 * (docs/required-actions.md, "Run with password"): the folder and version
 * checks the terminal wrapper makes, then `sudo -k -S` running the command,
 * the password on sudo's input once and only when sudo's own prompt asks.
 */

/** Where sudo lives, never a lookup on PATH: a program of that name there would be handed the password. */
const SUDO_PROGRAMS = ["/usr/bin/sudo", "/run/wrappers/bin/sudo", "/bin/sudo"];

/** How long a command may run before its outcome is unknown. */
export const ADMINISTRATOR_STEP_LIMIT_MS = 3_600_000;

export type AdministratorRunOptions = {
  /** The program that runs the command as root, for tests and journeys. */
  sudo?: string;
  limitMs?: number;
};

/**
 * Runs `run` as root. The password is this call's: its bytes are zeroed once
 * they are on sudo's input, or as soon as they never will be.
 */
export async function runAsAdministrator(
  run: TerminalStepRun,
  password: Buffer,
  options: AdministratorRunOptions = {},
): Promise<AdministratorStepResult> {
  try {
    refuseUnprintable(run);
    const folder = await folderRefusal(run);
    if (folder) return folder;
    const sudo = options.sudo ?? SUDO_PROGRAMS.find((program) => existsSync(program));
    if (!sudo) return { status: "not-run", reason: "sudo-failed" };
    return await underSudo(sudo, run, password, options.limitMs ?? ADMINISTRATOR_STEP_LIMIT_MS);
  } finally {
    password.fill(0);
  }
}

async function folderRefusal(run: TerminalStepRun): Promise<AdministratorStepResult | undefined> {
  if (!run.folder) return undefined;
  if (!statSync(run.folder, { throwIfNoEntry: false })?.isDirectory())
    return { status: "not-run", reason: "folder-missing" };
  if (!run.version) return undefined;
  const git = async (...args: string[]) =>
    (await promisify(execFile)("git", args, { cwd: run.folder, env: hostEnv() })).stdout.trim();
  const head = await git("rev-parse", "HEAD").catch(() => "");
  if (head !== run.version) return { status: "not-run", reason: "folder-version", head };
  const edits = await git("status", "--porcelain").catch(() => "unreadable");
  return edits ? { status: "not-run", reason: "folder-edits" } : undefined;
}

function underSudo(
  sudo: string,
  run: TerminalStepRun,
  password: Buffer,
  limitMs: number,
): Promise<AdministratorStepResult> {
  // Root's shell says this on the error stream before the command: everything
  // earlier is sudo's own, and nothing the command prints is read as sudo's.
  const started = `infinitary-started-${randomUUID()}`;
  return new Promise((resolve) => {
    const child = spawn(
      sudo,
      // `-k` checks the typed password itself and leaves no sudo ticket.
      [
        "-k",
        "-S",
        "-p",
        SUDO_PROMPT_ARGUMENT,
        "--",
        "/bin/sh",
        "-c",
        `echo ${started} >&2; exec /bin/sh -c "$0"`, // i18n-exempt: shell code
        run.command,
      ],
      {
        env: { ...hostEnv(), LC_ALL: "C" },
        ...(run.folder ? { cwd: run.folder } : {}),
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    let running = false;
    let typed = false;
    let before = "";
    let output = "";
    let refused: "wrong-password" | "not-admin" | undefined;
    let timedOut = false;
    const keep = (text: string) => {
      output = (output + text).slice(-2 * TERMINAL_OUTPUT_CHARS);
    };
    // Nothing more goes on the input: the command reads its end, never the password.
    const closeInput = () => {
      if (!child.stdin.writableEnded) child.stdin.end();
    };
    const limit = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
    }, limitMs);
    child.stdin.on("error", () => {});
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", keep);
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      if (running) return keep(chunk);
      before += chunk;
      const marker = before.indexOf(`${started}\n`);
      if (marker >= 0) {
        running = true;
        closeInput();
        keep(before.slice(marker + started.length + 1));
        before = before.slice(0, marker);
        return;
      }
      if (NOT_A_SUDOER.test(before)) refused = "not-admin";
      else if (before.split(SUDO_PROMPT).length > 2 || sudoRejected(before))
        refused = "wrong-password";
      if (refused) {
        closeInput();
        return;
      }
      if (!typed && before.includes(SUDO_PROMPT)) {
        typed = true;
        void writeSecret(password, child.stdin)
          // A sudo that ended before reading it says why by its exit.
          .catch(() => {})
          .finally(() => {
            password.fill(0);
            closeInput();
          });
      }
    });
    let settled = false;
    const settle = (result: AdministratorStepResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(limit);
      resolve(result);
    };
    child.once("error", () => settle({ status: "not-run", reason: "sudo-failed" }));
    child.once("close", (code) => {
      if (timedOut) return settle({ status: "unknown" });
      if (running)
        return settle(
          code === null
            ? { status: "unknown" }
            : { status: "ran", exit: code, output: outputTail(output) },
        );
      if (refused) return settle({ status: "not-run", reason: refused });
      const said = before.replaceAll(SUDO_PROMPT, "").trim().slice(-400);
      settle({ status: "not-run", reason: "sudo-failed", ...(said ? { said } : {}) });
    });
  });
}
