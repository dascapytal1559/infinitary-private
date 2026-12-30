import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  drawCard,
  drawSection,
  type Passage,
  parsePorcelain,
  pullRequestLines,
  SECTION_MAX,
  TITLE,
} from "../scripts/wording-change.mjs";
import { filledSections } from "../src/core/orchestrator/storySections";
import { storyPartRefusal } from "../src/core/pi/changePresentation";
import { stagedCardSectionSchema } from "../src/shared/cardSections";
import { withWordings } from "../src/shared/wordingMarks";

// Part repo-rule of the approved plan for outside request #406: a change that
// rewords a rule shows its old and new wording side by side, the marks read
// from git's own word diff (docs/testing.md, "Capturing pictures of a change").

// `git diff --unified=0 --word-diff=porcelain` of AGENTS.md in this
// repository's "docs(principles): a new feature works in every setup unless a
// named reason keeps one out", which reworded one line.
const newFeatureRule = [
  "diff --git a/AGENTS.md b/AGENTS.md",
  "index 642639a6c74..8aea36be9bf 100644",
  "--- a/AGENTS.md",
  "+++ b/AGENTS.md",
  "@@ -24 +24 @@ Product vision and interaction model: `.claude/skills/infinitary-design/readme.m",
  " - **A ",
  "-rule about",
  "+new feature works in every setup, and",
  "  what every computer keeps is written ",
  "-once,",
  "+once**; a setup stays out only",
  "  for ",
  "-every computer** (`docs/helper.md`,",
  "+a named reason (`docs/principles.md`, `docs/helper.md`,",
  '  "A new feature").',
  "~",
  "",
].join("\n");
const newFeatureBefore =
  '- **A rule about what every computer keeps is written once, for every computer** (`docs/helper.md`, "A new feature").';
const newFeatureAfter =
  '- **A new feature works in every setup, and what every computer keeps is written once**; a setup stays out only for a named reason (`docs/principles.md`, `docs/helper.md`, "A new feature").';
// The same diff without --word-diff, which holds each side's lines exactly.
const newFeatureLines = [
  ...newFeatureRule.split("\n").slice(0, 5),
  `-${newFeatureBefore}`,
  `+${newFeatureAfter}`,
  "",
].join("\n");

// The same diff of "docs(agents): restore the cut scope words in the project
// rule file": two whole lines added, then words added inside a line.
const restoredRules = [
  "diff --git a/AGENTS.md b/AGENTS.md",
  "index 718902aeb3e..987b1c86d7c 100644",
  "--- a/AGENTS.md",
  "+++ b/AGENTS.md",
  "@@ -35,0 +36,2 @@ Product vision and interaction model: `.claude/skills/infinitary-design/readme.m",
  "+- **Saved sessions and failures.** Nothing prunes a session (`docs/task-retention.md`). A provider-failed turn stays a `turn_failed` event, and `src/shared/authFailure.ts` alone classifies sign-in failures (`docs/firstmate-runaway-hardening.md`).",
  "~",
  "+- **Test rows.** Seed task rows through `seedTask`, never raw SQL (`docs/e2e-contracts.md`); a migration test that reverses a column a published view reads drops the views first (`docs/ui-plugins.md`).",
  "~",
  "@@ -37 +39 @@ Product vision and interaction model: `.claude/skills/infinitary-design/readme.m",
  " - **Docs.** `docs/` holds how the project works now, in the present tense. A record of what happened (a run, a measurement, an incident, ",
  "+a status,",
  "  an executed plan, ",
  "-evidence)",
  "+evidence, a prototype)",
  "  is never committed; it goes in the change's Verified section or the task's ",
  "-report.",
  "+report, and git history keeps how a rule got there.",
  "~",
  "",
].join("\n");
const restoredDocsBefore =
  "- **Docs.** `docs/` holds how the project works now, in the present tense. A record of what happened (a run, a measurement, an incident, an executed plan, evidence) is never committed; it goes in the change's Verified section or the task's report.";
const restoredDocsAfter =
  "- **Docs.** `docs/` holds how the project works now, in the present tense. A record of what happened (a run, a measurement, an incident, a status, an executed plan, evidence, a prototype) is never committed; it goes in the change's Verified section or the task's report, and git history keeps how a rule got there.";
const restoredLines = [
  ...restoredRules.split("\n").slice(0, 6),
  restoredRules.split("\n")[7],
  restoredRules.split("\n")[9],
  `-${restoredDocsBefore}`,
  `+${restoredDocsAfter}`,
  "",
].join("\n");

// The same diffs of resources/runbooks/naming/guide.md in this repository's
// "fix(delivery): follow project instructions for Git names": a word run
// only the old side has ("saying what the work does, ..."), and three old
// lines the new side breaks in four other places.
const namingBefore = [
  "Name every commit subject and pull request title as type(scope): summary or type: summary, with ! and a BREAKING CHANGE footer when warranted. Use feat, fix, chore, test, refactor, docs or perf. feat, fix and breaking changes drive releases; never call a fix a feature merely to force a release.",
  "Name a task's branch inf/ plus a few hyphenated lowercase words saying what the work does, such as inf/fix-login-timeout, and give it as the task's branch when you file or start it; the app adds a short code.",
  "Name a temporary branch you push only to request checks, such as a diagnostic check, tmp/ plus a few hyphenated lowercase words, such as tmp/check-windows-overlay.",
];
const namingAfter = [
  "Choose each name independently from the destination repository’s instructions on its base and the standing directions that apply there. Use these defaults only where those instructions leave room. If requirements genuinely conflict, surface the specific conflict; never bypass a repository check.",
  "Name every commit subject and pull request title as type(scope): summary or type: summary by default, with ! and a BREAKING CHANGE footer when warranted. Use feat, fix, chore, test, refactor, docs or perf. Choose the accurate type, not one that forces a release. Supply the intended squash subject and body, including any release footers, even when the pull request uses different words.",
  "Name a task's branch inf/ plus a few hyphenated lowercase words and a short identifying code by default. Give the final name when filing or starting the task; omit the code when the project calls for an exact name. Leave the name out to use the title slug and task code.",
  "Name a temporary branch pushed only to request checks tmp/ plus a few hyphenated lowercase words by default, such as tmp/check-windows-overlay.",
];
const namingHeader = [
  "diff --git a/resources/runbooks/naming/guide.md b/resources/runbooks/naming/guide.md",
  "index c529e98fb3..1a8d349842 100644",
  "--- a/resources/runbooks/naming/guide.md",
  "+++ b/resources/runbooks/naming/guide.md",
  "@@ -1,3 +1,4 @@",
];
const namingWords = [
  ...namingHeader,
  `+${namingAfter[0]}`,
  "~",
  " Name every commit subject and pull request title as type(scope): summary or type: ",
  "-summary,",
  "+summary by default,",
  "  with ! and a BREAKING CHANGE footer when warranted. Use feat, fix, chore, test, refactor, docs or perf. ",
  "-feat, fix and breaking changes drive releases; never call a fix a feature merely to force",
  "+Choose the accurate type, not one that forces",
  "  a release. ",
  "+Supply the intended squash subject and body, including any release footers, even when the pull request uses different words.",
  "~",
  " Name a task's branch inf/ plus a few hyphenated lowercase words",
  "-saying what the work does, such as inf/fix-login-timeout,",
  "  and ",
  "-give it as",
  "+a short identifying code by default. Give",
  "  the ",
  "-task's branch",
  "+final name",
  "  when ",
  "-you file",
  "+filing",
  "  or ",
  "-start it;",
  "+starting",
  "  the ",
  "-app adds a short",
  "+task; omit the code when the project calls for an exact name. Leave the name out to use the title slug and task",
  "  code.",
  "~",
  " Name a temporary branch ",
  "-you push",
  "+pushed",
  "  only to request ",
  "-checks, such as a diagnostic check,",
  "+checks",
  "  tmp/ plus a few hyphenated lowercase ",
  "-words,",
  "+words by default,",
  "  such as tmp/check-windows-overlay.",
  "~",
  "",
].join("\n");
const namingLines = [
  ...namingHeader,
  ...namingBefore.map((line) => `-${line}`),
  ...namingAfter.map((line) => `+${line}`),
  "",
].join("\n");

const text = (line: Passage["before"][number]) => line.map((run) => run.text).join("");
const changed = (line: Passage["before"][number]) =>
  line.filter((run) => run.changed).map((run) => run.text);

describe("parsePorcelain", () => {
  it("gives each side of a reworded line its exact wording and git's changed words", () => {
    const [passage, ...rest] = parsePorcelain(newFeatureRule, newFeatureLines);
    expect(rest).toEqual([]);
    expect(passage?.path).toBe("AGENTS.md");
    expect(passage?.newStart).toBe(24);
    expect(passage?.before.map(text)).toEqual([newFeatureBefore]);
    expect(passage?.after.map(text)).toEqual([newFeatureAfter]);
    expect(passage?.before.map(changed)).toEqual([
      ["rule about", "once,", "every computer** (`docs/helper.md`,"],
    ]);
    expect(passage?.after.map(changed)).toEqual([
      [
        "new feature works in every setup, and",
        "once**; a setup stays out only",
        "a named reason (`docs/principles.md`, `docs/helper.md`,",
      ],
    ]);
  });

  it("gives added lines no old side and closes up the space where added words sat", () => {
    const [added, reworded] = parsePorcelain(restoredRules, restoredLines);
    expect(added?.before).toEqual([]);
    expect(added?.newStart).toBe(36);
    expect(added?.after.map(text)).toEqual([
      restoredRules.split("\n")[5]?.slice(1),
      restoredRules.split("\n")[7]?.slice(1),
    ]);
    expect(added?.after.every((line) => line.every((run) => run.changed))).toBe(true);
    expect(reworded?.before.map(text)).toEqual([
      "- **Docs.** `docs/` holds how the project works now, in the present tense. A record of what happened (a run, a measurement, an incident, an executed plan, evidence) is never committed; it goes in the change's Verified section or the task's report.",
    ]);
    expect(reworded?.after.map(text)).toEqual([
      "- **Docs.** `docs/` holds how the project works now, in the present tense. A record of what happened (a run, a measurement, an incident, a status, an executed plan, evidence, a prototype) is never committed; it goes in the change's Verified section or the task's report, and git history keeps how a rule got there.",
    ]);
  });
});

describe("parsePorcelain where the sides differ in spaces and line breaks", () => {
  it("keeps the space before a word run only the old side has, and each side's own lines", () => {
    const [passage, ...rest] = parsePorcelain(namingWords, namingLines);
    expect(rest).toEqual([]);
    expect(passage?.before.map(text)).toEqual(namingBefore);
    expect(passage?.after.map(text)).toEqual(namingAfter);
    expect(passage?.before.map(changed)).toEqual([
      [
        "summary,",
        "feat, fix and breaking changes drive releases; never call a fix a feature merely to force",
      ],
      [
        "saying what the work does, such as inf/fix-login-timeout,",
        "give it as",
        "task's branch",
        "you file",
        "start it;",
        "app adds a short",
      ],
      ["you push", "checks, such as a diagnostic check,", "words,"],
    ]);
    expect(passage?.after[0]?.every((run) => run.changed)).toBe(true);
  });

  it("refuses a line diff that is not the word diff's own", () => {
    expect(() => parsePorcelain(namingWords, newFeatureLines)).toThrow(
      "the line diff has AGENTS.md @@ -24 +24 @@ where the word diff has resources/runbooks/naming/guide.md @@ -1,3 +1,4 @@",
    );
    const otherLines = namingLines.replace("drive releases", "drives releases");
    expect(() => parsePorcelain(namingWords, otherLines)).toThrow(
      "the word diff of resources/runbooks/naming/guide.md @@ -1,3 +1,4 @@ does not match its lines",
    );
  });
});

/** The words a body shows, with its marks and escapes taken off. */
const shown = (body: string) =>
  body
    .replace(/<[^>]+>/g, "")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");

describe("drawCard", () => {
  it("strikes removed words and marks added words, escaped", () => {
    const body = drawCard(parsePorcelain(newFeatureRule, newFeatureLines));
    expect(body).toContain("<del>rule about</del>");
    expect(body).toContain("<ins>new feature works in every setup, and</ins>");
    expect(body).toContain("AGENTS.md line 24");
    const tagged = (line: string) => line.replace("rule about", "<b> & rule about");
    expect(drawCard(parsePorcelain(tagged(newFeatureRule), tagged(newFeatureLines)))).toContain(
      "<del>&lt;b&gt; &amp; rule about</del>",
    );
  });

  it("leaves the space beside a struck word run outside its mark", () => {
    const body = drawCard(parsePorcelain(namingWords, namingLines));
    expect(body).toContain(
      "lowercase words <del>saying what the work does, such as inf/fix-login-timeout,</del> and ",
    );
  });

  // The app's stylesheet draws the figure by these elements and attributes, so
  // the body carries the ones the app itself writes around two plain quotes.
  it("is the figure the app draws from plain quotes, and stays as written when drawn", () => {
    const body = drawCard(parsePorcelain(newFeatureRule, newFeatureLines));
    const app = withWordings(
      `<figure data-inf-wording><figcaption class="inf-mono">AGENTS.md line 24</figcaption><blockquote data-inf-before>${newFeatureBefore}</blockquote><blockquote data-inf-after>${newFeatureAfter}</blockquote></figure>`,
    );
    const frame = (html: string) =>
      (html.replace(/ data-inf-(?:before|after)(?=>)/g, "").match(/<[^>]+>/g) ?? []).filter(
        (tag) => !/^<\/?(?:del|ins)>$/.test(tag),
      );
    expect(frame(app)).toContain('<div data-inf-wording-side="before">');
    expect(frame(body)).toEqual(frame(app));
    expect(withWordings(body)).toBe(body);
  });

  it("passes the merge card's own check on a story part", () => {
    expect(
      storyPartRefusal(drawCard(parsePorcelain(restoredRules, restoredLines)), TITLE),
    ).toBeUndefined();
  });
});

// This repository's "chore(fork): merge changes locally and sweep main each
// night": 20 passages over four rule pages, 30,182 characters of old and new
// wording, paragraphs of up to 2,029 characters and table rows among them. The
// story check refused its section for its lines and for its whole size.
const kept = (name: string) =>
  readFileSync(resolve(__dirname, `fixtures/wording-change/local-merges.${name}.txt`), "utf8");
const localMerges = parsePorcelain(kept("words"), kept("lines"));
/** Passages as one: what a page moved or added whole prints. */
const asOne = (passages: Passage[]): Passage => ({
  path: "FORK.md",
  oldStart: 1,
  newStart: 1,
  before: passages.flatMap((each) => each.before),
  after: passages.flatMap((each) => each.after),
});
const oneLine = (passage: Passage): Passage => ({
  ...passage,
  before: [passage.before.flat()],
  after: [passage.after.flat()],
});
const times = (count: number) => Array.from({ length: count }, () => localMerges).flat();

describe("drawSection, for a change of any size", () => {
  /** The section as the home saves it in the story, through the story check's own schema. */
  const saved = (passages: Passage[]) => {
    const { body, text: lines } = drawSection(passages);
    expect(storyPartRefusal(body, TITLE)).toBeUndefined();
    const staged = stagedCardSectionSchema.parse({
      title: TITLE,
      place: "before-after",
      card: body,
      text: lines,
    });
    return filledSections([staged], () => undefined)[0];
  };

  it.each([
    ["the measured change", localMerges],
    ["ten times it", times(10)],
    ["one passage of many lines", [asOne(times(10))]],
    ["one passage of one line", [oneLine(asOne(times(10)))]],
    ["a page only added", [{ ...asOne(times(10)), before: [] }]],
    ["a page only removed", [{ ...asOne(times(10)), after: [] }]],
  ])("the story check takes %s, with room left for the story's own words", (_, passages) => {
    // 200 for the section's own fields and title, beside the body and the lines.
    expect(JSON.stringify(saved(passages)).length).toBeLessThanOrEqual(SECTION_MAX + 200);
    expect(SECTION_MAX).toBeLessThanOrEqual(45_000);
  });

  it("quotes every word of the measured change on the card", () => {
    const words = shown(drawSection(localMerges).body);
    for (const line of localMerges.flatMap((each) => [...each.before, ...each.after]))
      expect(words).toContain(text(line));
  });

  it("shortens unchanged stretches before it leaves a passage out, and keeps each changed word", () => {
    // Four of its passages again: past the room whole, within it shortened.
    const { body } = drawSection([...localMerges, ...localMerges.slice(3, 7)]);
    expect(body).toContain("… stands for wording that did not change.");
    expect(body).not.toContain("too large to quote whole");
    const marked = localMerges.flatMap((each) => [...each.before, ...each.after]).flatMap(changed);
    for (const words of marked) expect(shown(body)).toContain(words);
  });

  it("quotes the passages that fit and counts the ones it cut or left out", () => {
    const { body } = drawSection(times(10));
    const whole = body.split("</figure>").slice(0, -1);
    const [, cut] = /(\d+) passages are cut or left out/.exec(body) ?? [];
    // The last figure is the passage cut to fit, so it counts among the cut.
    expect(whole.length - 1 + Number(cut)).toBe(200);
    expect(whole.at(-1)).toContain(" …</blockquote>");
  });
});

describe("pullRequestLines", () => {
  it("writes one diff block with the old line and the new", () => {
    expect(pullRequestLines(parsePorcelain(newFeatureRule, newFeatureLines))).toEqual([
      "```diff",
      "@@ AGENTS.md line 24 @@",
      `-${newFeatureBefore}`,
      `+${newFeatureAfter}`,
      "```",
    ]);
  });

  it("writes each side's lines as its file holds them", () => {
    expect(pullRequestLines(parsePorcelain(namingWords, namingLines))).toEqual([
      "```diff",
      "@@ resources/runbooks/naming/guide.md line 1 @@",
      ...namingBefore.map((line) => `-${line}`),
      ...namingAfter.map((line) => `+${line}`),
      "```",
    ]);
  });

  it("breaks a paragraph over 1,000 characters between words, each part with its sign", () => {
    const long = localMerges.find((each) => each.newStart === 344);
    if (!long) throw new Error("the kept change lost its passage at FORK.md line 344");
    const paragraph = { ...long, before: [], after: [long.before.flat()] };
    const lines = pullRequestLines([paragraph]).slice(2, -1);
    expect(lines).toHaveLength(2);
    expect(lines.every((line) => line.startsWith("+") && line.length <= 1000)).toBe(true);
    expect(lines.map((line) => line.slice(1)).join(" ")).toBe(text(long.before.flat()));
  });

  it("stays within the story's line bound and says how many lines it left out", () => {
    const many = parsePorcelain(restoredRules.repeat(5), restoredLines.repeat(5));
    const lines = pullRequestLines(many, SECTION_MAX);
    expect(lines).toHaveLength(20);
    // Five copies of two passages: 5 × (1 + 2) + 5 × (1 + 1 + 1) = 30 lines, 17 kept.
    expect(lines.at(-1)).toBe("13 more lines of reworded passages are in this change's file diff.");
    expect(lines.at(-2)).toBe("```");
  });
});
