import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, it, vi } from "vitest";
import { git } from "../src/core/workspace/git";
import { checkLocalMergeTree, LocalMergeConflict } from "../src/core/workspace/localLand";
import { scratchDir } from "./helpers/scratchDirs";

/**
 * INF-1293: changes that each add a row to FORK.md merge without a clash, also
 * when a branch forked before this driver was on main, and an edit of one row
 * by both still clashes. Data: this repository's FORK.md, .gitattributes and
 * driver, read through the app's own clash check.
 */
// Integration budget (docs/test-cohorts.md): real git, three merges in the slowest case.
vi.setConfig({ testTimeout: 20_000 });

const PAGE = readFileSync("FORK.md", "utf8");
/** The rows of the first table, whose last one is where new rows gather. */
const ROWS = (PAGE.split("\n## Superseded by upstream\n")[0] ?? "")
  .split("\n")
  .filter((line) => line.startsWith("| "));
const LAST = ROWS.at(-1) ?? "";
const added = (name: string) => `| ${name} ([a.ts](src/a.ts)) | Does it | He asked | Cards |`;
const withRow = (name: string) => PAGE.replace(LAST, () => `${LAST}\n${added(name)}`);
const withEdit = (word: string) => PAGE.replace(LAST, () => LAST.replace(" | ", ` | ${word} `));

/** What the app's check answers for a branch holding `theirs` once main holds `ours`: the merged page. */
async function merged(ours: string, theirs: string): Promise<string> {
  const dir = scratchDir("infinitary-fork-rows-");
  const commit = async (page: string) => {
    writeFileSync(join(dir, "FORK.md"), page);
    await git(dir, ["add", "--all"]);
    await git(dir, ["commit", "--quiet", "-m", "page"]);
    return git(dir, ["rev-parse", "HEAD"]);
  };
  await git(dir, ["init", "--quiet", "--initial-branch=main"]);
  await git(dir, ["config", "user.name", "Test"]);
  await git(dir, ["config", "user.email", "test@localhost"]);
  const base = await commit(PAGE);
  await git(dir, ["checkout", "--quiet", "-b", "waiting"]);
  const head = await commit(theirs);
  // The driver reaches main only after the branch left it.
  await git(dir, ["checkout", "--quiet", "-B", "main", base]);
  mkdirSync(join(dir, "fork"));
  for (const file of [".gitattributes", "fork/merge-rows.sh"])
    copyFileSync(resolve(file), join(dir, file));
  await git(dir, ["config", "merge.fork-rows.driver", "bash fork/merge-rows.sh %O %A %B"]);
  const target = await commit(ours);
  const tree = await checkLocalMergeTree(dir, "main", target, head);
  return git(dir, ["show", `${tree}:FORK.md`], { trim: false });
}

it("keeps both rows two changes add at one spot, and every other line once", async () => {
  const page = await merged(withRow("Mine"), withRow("Yours"));
  expect(page.split("\n").sort()).toEqual(
    [...PAGE.split("\n"), added("Mine"), added("Yours")].sort(),
  );
});

it("takes a row added beside one main edits, without the row's old words", async () => {
  const page = await merged(withEdit("Now"), withRow("Yours"));
  expect(page).toBe(
    PAGE.replace(LAST, () => `${LAST.replace(" | ", " | Now ")}\n${added("Yours")}`),
  );
});

it("clashes when both edit one row, one removes a row the other edits, or both edit one sentence", async () => {
  const sentence = (word: string) => PAGE.replace("# Infinitary fork\n", `# ${word} fork\n`);
  for (const [ours, theirs] of [
    [withEdit("Now"), withEdit("Then")],
    [PAGE.replace(`${LAST}\n`, ""), withEdit("Then")],
    [sentence("One"), sentence("Two")],
  ] as const) {
    expect(ours).not.toBe(theirs);
    await expect(merged(ours, theirs)).rejects.toThrow(LocalMergeConflict);
  }
});
