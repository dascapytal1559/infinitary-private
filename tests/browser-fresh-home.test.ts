import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { chromium } from "@playwright/test";
import { CLAUDE_CHIP_INSTALL_NOTE, CLAUDE_CLIENT_MISSING_TEXT } from "@shared/claudeClient";
import type { InvokeResponse } from "@shared/ipc";
import { afterEach, expect, test, vi } from "vitest";
import { resolveAgyExecutable } from "../src/core/antigravity/agyExecutable";
import { resolveClaudeExecutable } from "../src/core/claude/claudeCli";
import { defaultClaudeConfigDir } from "../src/core/claude/claudeQuota";
import { findCodex } from "../src/core/codex/codexCli";
import { CHROMIUM_TEMP, commandChromiumOptions } from "./helpers/browserChromiumTemp";
import { readHome } from "./helpers/browserFreshHome";
import type { FreshHomeAnswers } from "./helpers/browserProvided";
import { scratchDir } from "./helpers/scratchDirs";

// Five times the slowest case's fastest run on the Linux check machine
// (3.5 s), rounded up (docs/test-cohorts.md, "Budgets").
vi.setConfig({ testTimeout: 20_000 });

/**
 * The browser layer's homes (docs/testing.md, "The browser layer") read the
 * same on a computer with Claude Code as on one without: each boot finds no
 * Claude Code and no Claude login of the computer it runs on, so the Claude
 * chip says to install Claude Code on a developer's Mac as in CI, and no boot
 * runs the computer's own Claude Code. The same holds for its Antigravity and
 * Codex CLIs. The computer's programs here are stand-ins on the search path
 * that leave a mark when anything runs them.
 */

afterEach(() => {
  vi.unstubAllEnvs();
});

/** A Claude Code on this computer's search path; `ran` exists once anything has run it. */
function installedClaudeCode(): { ran: string } {
  const bin = scratchDir("infinitary-installed-claude-");
  const ran = join(bin, "ran");
  const client = join(bin, "claude");
  writeFileSync(client, `#!/bin/sh\n: > "${ran}"\necho "2.1.999 (Claude Code)"\n`);
  chmodSync(client, 0o755);
  vi.stubEnv("PATH", `${bin}${delimiter}${process.env.PATH ?? ""}`);
  vi.stubEnv("INFINITARY_CLAUDE_CLI", undefined);
  vi.stubEnv("FM3000_CLAUDE_CLI", undefined);
  return { ran };
}

function claudeRow(answers: FreshHomeAnswers) {
  const providers = answers.plain["inf:auth:providers"] as InvokeResponse<"inf:auth:providers">;
  return providers.find((provider) => provider.id === "anthropic-claude");
}

test("the fresh home on a computer with Claude Code reads as one without, and never runs it", async () => {
  const { ran } = installedClaudeCode();
  // Without the home's own Claude Code location, the core finds this one.
  expect(resolveClaudeExecutable()).toBeDefined();

  const answers = await readHome();

  expect(claudeRow(answers)).toMatchObject({
    authTypes: [],
    unavailable: { note: CLAUDE_CHIP_INSTALL_NOTE, detail: CLAUDE_CLIENT_MISSING_TEXT },
    connected: false,
  });
  expect(existsSync(ran)).toBe(false);
});

test("a seeded home's core finds no Claude Code or Claude login of this computer's, and the test's come back after", async () => {
  const { ran } = installedClaudeCode();
  const testHome = process.env.HOME;
  const testClaudeDir = defaultClaudeConfigDir();
  const testClient = process.env.INFINITARY_CLAUDE_CLI;
  const seen: { client?: string; claudeDir?: string; homeExisted?: boolean } = {};

  const answers = await readHome(() => {
    seen.client = resolveClaudeExecutable();
    seen.claudeDir = defaultClaudeConfigDir();
    seen.homeExisted = existsSync(dirname(seen.claudeDir));
  });

  expect(claudeRow(answers)).toMatchObject({ authTypes: [], connected: false });
  expect(seen.client).toBeUndefined();
  expect(seen.claudeDir).not.toBe(testClaudeDir);
  expect(seen.homeExisted).toBe(true);
  expect(existsSync(dirname(seen.claudeDir ?? ""))).toBe(false);
  expect(existsSync(ran)).toBe(false);
  expect(process.env.HOME).toBe(testHome);
  expect(process.env.INFINITARY_CLAUDE_CLI).toBe(testClient);
  expect(defaultClaudeConfigDir()).toBe(testClaudeDir);
});

/**
 * The computer's Antigravity and Codex CLIs: stand-ins in the folder their
 * installers use, `~/.local/bin`, which is also on its search path, that
 * answer their version as the real ones do and leave a mark when anything
 * runs them.
 */
function installedAgyAndCodex(): { bin: string; ran: string[] } {
  const home = scratchDir("infinitary-installed-agy-codex-");
  const bin = join(home, ".local", "bin");
  mkdirSync(bin, { recursive: true });
  const programs: [string, string][] = [
    ["agy", "1.9.9"],
    ["codex", "codex-cli 0.999.0"],
  ];
  for (const [name, version] of programs) {
    writeFileSync(
      join(bin, name),
      `#!/bin/sh\n: > "${join(bin, `${name}-ran`)}"\necho "${version}"\n`,
    );
    chmodSync(join(bin, name), 0o755);
  }
  vi.stubEnv("HOME", home);
  vi.stubEnv("PATH", `${bin}${delimiter}${process.env.PATH ?? ""}`);
  for (const name of ["AGY_CLI", "CODEX_CLI"]) {
    vi.stubEnv(`INFINITARY_${name}`, undefined);
    vi.stubEnv(`FM3000_${name}`, undefined);
  }
  return { bin, ran: programs.map(([name]) => join(bin, `${name}-ran`)) };
}

// Intent: a browser test's boot reads none of the computer's Antigravity or
// Codex CLIs, so its program updates answer is the same on every computer
// (follow-up to the language sweep, which named the computer in Settings →
// General's updates table). With no program found, no newest release is read.
test("the fresh home on a computer with the Antigravity and Codex CLIs lists no program to update, and never runs them", async () => {
  const { bin, ran } = installedAgyAndCodex();
  // Without the home's own locations, the core finds these.
  expect(resolveAgyExecutable(process.env)).toBe(join(bin, "agy"));
  expect(findCodex(process.env, process.platform)).toBe(join(bin, "codex"));

  const answers = await readHome();

  const updates = answers.plain[
    "inf:program-updates:status"
  ] as InvokeResponse<"inf:program-updates:status">;
  expect(updates.computers.flatMap((computer) => computer.programs)).toEqual([]);
  expect(ran.filter((mark) => existsSync(mark))).toEqual([]);
});

// A browser run whose every test passed failed on Linux naming a seeded
// home's throwaway home folder as left behind: the page guard's Chromium,
// started while that home booted, took the boot's HOME and wrote its font
// cache there after the boot had removed the folder. A launch after the boot
// stands for a start that outlasts it. A boot and a Chromium start: its
// fastest Linux run took 1.46 s, so its budget is 10 s (docs/test-cohorts.md,
// "Budgets").
test("a Chromium a browser command starts during a seeded home's boot keeps out of that boot's home folder", async () => {
  const seen: { bootHome?: string; options?: { headless: boolean; env: Record<string, string> } } =
    {};

  await readHome(() => {
    seen.bootHome = process.env.HOME;
    seen.options = commandChromiumOptions({ headless: true });
  });

  expect(seen.options?.env.HOME).toBe(join(tmpdir(), CHROMIUM_TEMP));
  const browser = await chromium.launch(seen.options);
  await browser.close();
  expect(existsSync(seen.bootHome ?? "")).toBe(false);
});
