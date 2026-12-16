import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import {
  ADMINISTRATOR_STEP_ORDER,
  type AdministratorStepResult,
  administratorStepOrders,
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

/** sudo-rs, Ubuntu's sudo, words an account it lets run nothing its own way. */
const SUDO_RS_REFUSED = /I'm sorry .+\. I'm afraid I can't do that/; // i18n-exempt: sudo's own words

/** How long a command may run before its outcome is unknown. */
export const ADMINISTRATOR_STEP_LIMIT_MS = 3_600_000;

/** How long a run that ended, or was told to, may still hold its pipes open. */
const LET_GO_MS = 5_000;

export type AdministratorRunOptions = {
  /** The program that runs the command as root, for tests and journeys. */
  sudo?: string;
  /** The git that reads a pinned folder, for tests. */
  git?: string;
  limitMs?: number;
  letGoMs?: number;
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
    const limitMs = options.limitMs ?? ADMINISTRATOR_STEP_LIMIT_MS;
    const began = Date.now();
    // The folder's checks spend the same limit, so a git that hangs cannot keep
    // the password; whatever it answers late starts no sudo.
    const deadline = AbortSignal.timeout(limitMs);
    const folder = await folderRefusal(run, options.git ?? "git", deadline);
    if (deadline.aborted) return { status: "not-run", reason: "sudo-failed" };
    if (folder) return folder;
    const sudo = options.sudo ?? SUDO_PROGRAMS.find((program) => existsSync(program));
    if (!sudo) return { status: "not-run", reason: "sudo-failed" };
    return await underSudo(sudo, run, password, {
      limitMs: limitMs - (Date.now() - began),
      letGoMs: options.letGoMs ?? LET_GO_MS,
    });
  } finally {
    password.fill(0);
  }
}

/** Takes the password out of an order's `args`: the link that delivered them holds them until it answers. */
export function takeAdministratorOrder(args: unknown): { run: TerminalStepRun; password: Buffer } {
  const [{ password, ...run }] =
    administratorStepOrders[ADMINISTRATOR_STEP_ORDER].request.parse(args);
  if (Array.isArray(args)) args.length = 0;
  return { run, password: Buffer.from(password, "utf8") };
}

async function folderRefusal(
  run: TerminalStepRun,
  program: string,
  signal: AbortSignal,
): Promise<AdministratorStepResult | undefined> {
  if (!run.folder) return undefined;
  if (!statSync(run.folder, { throwIfNoEntry: false })?.isDirectory())
    return { status: "not-run", reason: "folder-missing" };
  if (!run.version) return undefined;
  // Settled by the deadline itself: a git that exited can leave a helper holding
  // its pipes, which `execFile` would wait for and its `signal` no longer ends.
  const git = (...args: string[]) =>
    new Promise<string>((resolve, reject) => {
      if (signal.aborted) return reject(signal.reason);
      const child = execFile(
        program,
        args,
        { cwd: run.folder, env: hostEnv() },
        (error, stdout) => {
          signal.removeEventListener("abort", stop);
          if (error) reject(error);
          else resolve(stdout.trim());
        },
      );
      const stop = () => {
        child.stdout?.destroy();
        child.stderr?.destroy();
        child.kill("SIGKILL");
        reject(signal.reason);
      };
      signal.addEventListener("abort", stop, { once: true });
    });
  const head = await git("rev-parse", "HEAD").catch(() => "");
  if (head !== run.version) return { status: "not-run", reason: "folder-version", head };
  const edits = await git("status", "--porcelain").catch(() => "unreadable");
  return edits ? { status: "not-run", reason: "folder-edits" } : undefined;
}

function underSudo(
  sudo: string,
  run: TerminalStepRun,
  password: Buffer,
  { limitMs, letGoMs }: { limitMs: number; letGoMs: number },
): Promise<AdministratorStepResult> {
  // Root's shell says this on the error stream before the command: everything
  // earlier is sudo's own, and nothing the command prints is read as sudo's.
  const started = `infinitary-started-${randomUUID()}`;
  return new Promise((resolve) => {
    const child = spawn(
      sudo,
      // `-k` checks the typed password itself and makes no sudo ticket.
      [
        "-k",
        "-S",
        "-p",
        SUDO_PROMPT_ARGUMENT,
        "--",
        "/bin/sh",
        "-c",
        // The command's own input is empty, whatever is left on sudo's.
        `echo ${started} >&2; exec /bin/sh -c "$0" </dev/null`, // i18n-exempt: shell code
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
    // Nothing more goes on the input once sudo is past asking.
    const closeInput = () => {
      if (!child.stdin.writableEnded) child.stdin.end();
    };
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
        // A sudo that asked for nothing leaves the password unused.
        if (!typed) password.fill(0);
        closeInput();
        keep(before.slice(marker + started.length + 1));
        before = before.slice(0, marker);
        return;
      }
      if (NOT_A_SUDOER.test(before) || SUDO_RS_REFUSED.test(before)) refused = "not-admin";
      else if (before.split(SUDO_PROMPT).length > 2 || sudoRejected(before))
        refused = "wrong-password";
      if (refused) {
        password.fill(0);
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
    let lettingGo: NodeJS.Timeout | undefined;
    const settle = (result: AdministratorStepResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(limit);
      clearTimeout(lettingGo);
      resolve(result);
    };
    const ended = (code: number | null) => {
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
    };
    // A program the command left behind can hold the pipes, and root's may ignore
    // the signal or outlive sudo, so no run waits for them past `letGoMs`.
    const letGo = (code: number | null) => {
      lettingGo ??= setTimeout(() => {
        for (const stream of [child.stdin, child.stdout, child.stderr]) stream.destroy();
        child.kill("SIGKILL");
        child.unref();
        ended(code);
      }, letGoMs);
    };
    const limit = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
      letGo(null);
    }, limitMs);
    // No process id means nothing started; any later error, such as a signal
    // that was refused, says nothing of what ran.
    child.on("error", () =>
      settle(
        child.pid === undefined
          ? { status: "not-run", reason: "sudo-failed" }
          : { status: "unknown" },
      ),
    );
    child.once("exit", (code) => letGo(code));
    child.once("close", ended);
  });
}
