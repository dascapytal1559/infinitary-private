import {
  appendFileSync,
  chmodSync,
  mkdirSync,
  mkdtempSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { expect, it } from "vitest";
import { writeMockClaudeClient } from "../../e2e/mockClaudeClient";
import { scratchDir } from "../../helpers/scratchDirs";

import { leaveProgram } from "./program";

it(
  "makes scratch state and intentionally leaves a program only when asked by the approved cleanup regression",
  async () => {
    expect(scratchDir("infinitary-fixture-scratch-")).toContain(tmpdir());
    const home = scratchDir("infinitary-fixture-home-");
    const stub = writeMockClaudeClient(home, {
      turns: { baseUrl: "http://127.0.0.1:9", client: process.execPath },
    });
    expect(dirname(stub), "immutable preparation is separate from HOME state").not.toBe(home);
    if (process.env.INFINITARY_FIXTURE_LEAK) {
      const stray = mkdtempSync(join(tmpdir(), process.env.INFINITARY_FIXTURE_LEAK));
      if (process.env.INFINITARY_FIXTURE_SHUT) {
        writeFileSync(join(stray, "output.txt"), "");
        chmodSync(stray, 0o500);
      }
      const outside = process.env.INFINITARY_FIXTURE_LINK;
      if (outside) {
        mkdirSync(join(stray, "worktrees", "t-late"), { recursive: true });
        writeFileSync(join(stray, "worktrees", "t-late", ".git"), "");
        // A junction is the folder link Windows lets any account make.
        symlinkSync(outside, join(stray, "link"), "junction");
        for (let n = 0; n < 30; n++)
          writeFileSync(join(stray, `z${String(n).padStart(2, "0")}`), "");
      }
    }

    await leaveProgram(home);
    if (process.env.INFINITARY_FIXTURE_WAIT) {
      appendFileSync(process.env.INFINITARY_FIXTURE_WAIT, home);
      await new Promise(() => {});
    }
  },
  // The controlling test owns the deadline for its live contender.
  process.env.INFINITARY_FIXTURE_WAIT ? 0 : undefined,
);
