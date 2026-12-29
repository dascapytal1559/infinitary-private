// The fork's cases of the change's base (FORK.md, "One base for a whole branch check"), registered inside
// release-workflows-change-base.test.ts, whose scratch checkout and stand-in for GitHub they run against.
import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { reachTimings } from "../../scripts/unit-repeats.ts";
import type { MainMoves } from "./mainMovesStandIn";
import { loadCi, outputsOf, root, workflowValue } from "./releaseWorkflows";

type ChangeBase = (
  api: StandIn,
  event?: string,
  seconds?: string,
  inputs?: { from: string },
) => Promise<Record<string, string | undefined>>;
type StandIn = { url: string; askedOfMain: { authorization?: string }[] };
type OneBaseHome = {
  scratch: () => {
    dir: string;
    env: Record<string, string | undefined>;
    git: (...args: string[]) => string;
    commit: (file: string) => string;
    changeBase: ChangeBase;
  };
  standIn: (answer: { runs: [] }, main?: MainMoves & { refuseFirst?: number }) => Promise<StandIn>;
};

export function oneBaseCases({ scratch, standIn }: OneBaseHome) {
  // Run 52273088650's branch was built on a main GitHub did not have
  // yet. Main reached it while the run was going, so the code checks started 28
  // parts and parts 23 and 28 counted 26 and refused to run, in a rerun too.
  describe("a main that gains the branch's own commits while the run is going", () => {
    const created_at = "2026-12-28T10:10:45Z";
    const ci = loadCi().jobs;
    const fromOf = (job: string, needs = {}) =>
      String(
        workflowValue(
          String(
            ci[job]?.steps.find(({ name }) => name === "Find the change's base")?.with?.from ?? "",
          ),
          { github: { event_name: "push" }, needs },
        ),
      );

    /** A branch on two commits: one a local main had first, and its own. */
    function builtOnAnUnpushedMain(
      carried: string[] = ["carried.txt"],
      own: string[] = ["own.txt"],
    ) {
      const repo = scratch();
      const { git, commit } = repo;
      const start = commit("main.txt");
      git("checkout", "-q", "-b", "inf/built-ahead");
      const add = (files: string[]) => files.map((file) => commit(file)).at(-1) ?? "";
      const unpushed = add(carried);
      add(own);
      const main: MainMoves = {
        created_at,
        moves: [{ before: "0".repeat(40), after: start, timestamp: "2026-12-28T09:31:43Z" }],
      };
      const mainReachesOrigin = () => {
        git("branch", "-q", "-f", "main", unpushed);
        main.moves.push({ before: start, after: unpushed, timestamp: "2026-12-28T10:41:12Z" });
      };
      return { ...repo, start, unpushed, main, mainReachesOrigin };
    }

    it("runs a part of the tests as the code checks counted it, and a rerun's too", async () => {
      // Real test files, the slowest first, so the branch's own fill more parts
      // than start at once and the carried ones add at least one more.
      const slowest = Object.entries(reachTimings())
        .filter(([file]) => file.endsWith(".test.ts"))
        .toSorted(([, a], [, b]) => b - a)
        .map(([file]) => file);
      const { dir, start, main, mainReachesOrigin, changeBase } = builtOnAnUnpushedMain(
        slowest.slice(40, 80),
        slowest.slice(0, 40),
      );
      const reach = async (base: string, ...args: string[]) => {
        const output = join(dir, "reach-output");
        writeFileSync(output, "");
        const { stdout } = await promisify(execFile)(
          process.execPath,
          [
            join(root, "scripts/unit-repeats.ts"),
            ...["--reach", "--root", join(dir, "checked"), "--base", base],
            ...args,
          ],
          { env: { ...process.env, GITHUB_OUTPUT: output } },
        );
        return { stdout, ...outputsOf(output) } as { stdout: string; later?: string };
      };
      const api = await standIn({ runs: [] }, main);

      const codeChecks = await changeBase(api, "push", "20", { from: fromOf("code-checks") });
      expect(codeChecks.base).toBe(start);
      const { later } = await reach(start, "--later-parts");
      const parts = JSON.parse(later ?? "[]") as { part: number; parts: number }[];
      expect(parts.length).toBeGreaterThan(0);

      mainReachesOrigin();
      const needs = {
        "code-checks": {
          outputs: {
            base: workflowValue(String(ci["code-checks"]?.outputs?.base ?? ""), {
              steps: { base: { outputs: { base: codeChecks.base } } },
            }),
          },
        },
      };
      const read = api.askedOfMain.length;
      const wide = await changeBase(api, "push", "20", {
        from: fromOf("reached-tests-wide-parts", needs),
      });
      expect(api.askedOfMain).toHaveLength(read);
      const last = parts.at(-1);
      const { stdout } = await reach(wide.base ?? "", "--part", `${last?.part}/${last?.parts}`);
      expect(stdout).toContain(`This step runs part ${last?.part}/${last?.parts}, `);

      // Every other job, and a rerun of the code checks themselves, finds it again.
      for (const job of [
        "code-checks",
        "reached-tests",
        "reached-tests-parts",
        "browser-tests",
        "build",
        "journeys-list",
      ])
        expect((await changeBase(api, "push", "20", { from: fromOf(job) })).base, job).toBe(start);
    }, 60_000);

    it("reads as far back as the run's creation in a rerun days later", async () => {
      const { git, commit, start, unpushed, main, mainReachesOrigin, changeBase } =
        builtOnAnUnpushedMain();
      mainReachesOrigin();
      let before = unpushed;
      for (let move = 1; move <= 100; move++) {
        const after = move.toString(16).padStart(40, "0");
        main.moves.push({ before, after, timestamp: "2026-12-30T08:00:00Z" });
        before = after;
      }
      git("checkout", "-q", "main");
      const now = commit("newest.txt");
      git("checkout", "-q", "inf/built-ahead");
      main.moves.push({ before, after: now, timestamp: "2026-12-31T08:00:00Z" });
      expect((await changeBase(await standIn({ runs: [] }, main))).base).toBe(start);
    });

    it("measures a run created after main moved from main's new commit", async () => {
      const { unpushed, main, mainReachesOrigin, changeBase } = builtOnAnUnpushedMain();
      mainReachesOrigin();
      main.created_at = "2026-12-28T11:00:00Z";
      expect((await changeBase(await standIn({ runs: [] }, main))).base).toBe(unpushed);
    });

    it("tries a refused read again, and stops for a rerun after three", async () => {
      const { start, main, mainReachesOrigin, changeBase } = builtOnAnUnpushedMain();
      mainReachesOrigin();
      const api = await standIn({ runs: [] }, { ...main, refuseFirst: 2 });
      expect((await changeBase(api)).base).toBe(start);
      expect(api.askedOfMain[0]?.authorization).toBe("Bearer token-of-this-run");

      const refused = await standIn({ runs: [] }, { ...main, refuseFirst: 3 });
      expect(await changeBase(refused).catch((error: unknown) => error)).toMatchObject({
        code: 1,
        stderr: expect.stringContaining("::error title=Main's version unread::"),
      });
    });

    it("stops when GitHub's record does not name main's commit yet", async () => {
      const { git, unpushed, main, changeBase } = builtOnAnUnpushedMain();
      git("branch", "-q", "-f", "main", unpushed);
      expect(
        await changeBase(await standIn({ runs: [] }, main)).catch((error: unknown) => error),
      ).toMatchObject({ code: 1, stderr: expect.stringContaining(unpushed) });
    });

    it("measures a request's edited rounds from the base their parts were counted from", () => {
      const { git, dir, env, start, mainReachesOrigin } = builtOnAnUnpushedMain(
        ["scripts/a.ts", "src/a.ts"],
        ["tests/helpers/a.ts", ".github/windows-tests/a.ps1"],
      );
      const version = git("rev-parse", "HEAD");
      const list = ci["edited-rounds-list"];
      const checkout = list?.steps.find(({ id }) => id === "checkout")?.run ?? "false";
      const output = join(dir, "rounds-output");
      mkdirSync(join(dir, "runner"));
      const baseOf = (counted: string) => {
        git("push", "-q", "--force", "--all", "origin");
        const cwd = join(dir, "rounds");
        rmSync(cwd, { recursive: true, force: true });
        mkdirSync(cwd);
        writeFileSync(output, "");
        execFileSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", checkout], {
          cwd,
          env: {
            ...env,
            TOKEN: "token-of-this-run",
            VERSION: version,
            COUNTED_BASE: counted,
            RUNNER_TEMP: join(dir, "runner"),
            GITHUB_WORKSPACE: cwd,
            GITHUB_SERVER_URL: dir,
            GITHUB_REPOSITORY: "origin.git",
            GITHUB_SHA: version,
            GITHUB_ENV: join(dir, "rounds-env"),
            GITHUB_OUTPUT: output,
          },
          stdio: "pipe",
        });
        return outputsOf(output).base ?? "";
      };
      const counted = baseOf("");
      expect(counted).toBe(start);
      mainReachesOrigin();
      const handed = workflowValue(String(list?.outputs?.base ?? ""), {
        steps: { checkout: { outputs: { base: counted } } },
      });
      const given = workflowValue(String(ci["edited-rounds"]?.env?.COUNTED_BASE ?? ""), {
        needs: { "edited-rounds-list": { outputs: { base: handed } } },
      });
      expect(baseOf(String(given))).toBe(start);
    });
  });
}
