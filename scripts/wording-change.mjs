/**
 * Old and new wording side by side (docs/testing.md, "Capturing pictures of a
 * change"). A change in this repository that rewords a rule shows each
 * reworded passage's old and new wording on its plan card and merge card, in
 * place of a no-picture line.
 *
 *   node scripts/wording-change.mjs --out <file.html> [--base <commit> [--head <commit>]] -- <path>...
 *
 * With --base it compares that commit with --head (HEAD unless named), for a
 * merge card; with none it compares HEAD with the working copy's uncommitted
 * edit, for a plan card. It writes the card's section body to --out and
 * prints the story section, `{title, place, body, text}`, as JSON: place
 * before-after, body the written file, text the pull request's lines. A
 * change of any size prints a section the story check takes (SECTION_MAX).
 *
 * The marks come from `git diff --word-diff=porcelain` and each side's
 * wording from the same diff's lines, never from the author: removed words
 * are struck through on --danger-dim and added words sit on --ok-dim. The
 * body is the app's wording figure as the app draws it, sides and marks
 * already in place (docs/card-authoring.md, "Old and new wording"): given
 * plain quotes the app would mark them itself, and it marks no passage past
 * 600 words and punctuation marks, which one long rule paragraph reaches.
 */

import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { presentationMarkdownText } from "../src/core/forge/presentationText.ts";

export const TITLE = "Old and new wording";
/** The story's own bound on a section's pull request lines. */
const TEXT_LINES_MAX = 20;
/** The story's own bound on one of those lines, in characters. */
const TEXT_LINE_MAX = 1000;
/**
 * What the section may take of the 60,000 characters of JSON a whole story
 * holds, counted as the story saves it: the rest is for the story's own words.
 */
export const SECTION_MAX = 45_000;
/** The part of SECTION_MAX the card always leaves for the pull request's lines. */
const TEXT_ROOM = 5_000;
/** Past this an unchanged stretch loses its middle, in a change too large to quote whole. */
const UNCHANGED_MAX = 160;

/**
 * The hunks of a unified diff: each one's path, the numbers in its header and
 * its lines as git printed them, prefix included.
 */
function hunksOf(diff) {
  const hunks = [];
  let path;
  let hunk;
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) {
      path = undefined;
      hunk = undefined;
    } else if (!hunk && line.startsWith("--- a/")) {
      path = line.slice(6);
    } else if (!hunk && line.startsWith("+++ b/")) {
      path = line.slice(6);
    } else if (line.startsWith("@@ ")) {
      const header = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (!header || path === undefined) throw new Error(`unreadable hunk: ${line}`);
      hunk = { path, header: header[0], oldStart: Number(header[1]), newStart: Number(header[3]), lines: [] };
      hunks.push(hunk);
    } else if (hunk && line.length > 0) {
      hunk.lines.push(line);
    }
  }
  return hunks;
}

const space = (char) => /\s/.test(char);

/**
 * One side's lines, exactly as its file holds them, split into runs: the
 * words of `pieces` marked changed (`sign` lines of the word diff) sit in
 * changed runs, and a space is changed only between two words of one changed
 * piece, so the space beside a mark stays outside it.
 */
function markLines(lines, pieces, sign, where) {
  const owner = lines.map((line) => new Array(line.length));
  let row = 0;
  let column = 0;
  const nextWordChar = () => {
    while (row < lines.length && (column >= lines[row].length || space(lines[row][column]))) {
      if (column >= lines[row].length) {
        row += 1;
        column = 0;
      } else column += 1;
    }
  };
  pieces.forEach((piece, index) => {
    for (let at = 1; at < piece.length; at += 1) {
      if (space(piece[at])) continue;
      nextWordChar();
      if (row >= lines.length || lines[row][column] !== piece[at]) {
        throw new Error(`the word diff of ${where} does not match its lines`);
      }
      owner[row][column] = { index, changed: piece[0] === sign };
      column += 1;
    }
  });
  nextWordChar();
  if (row < lines.length) throw new Error(`the word diff of ${where} does not match its lines`);
  return lines
    .map((line, row) => {
      const runs = [];
      for (let at = 0; at < line.length; at += 1) {
        let changed = owner[row][at]?.changed ?? false;
        if (!owner[row][at]) {
          const before = owner[row].findLast((each, index) => each && index < at);
          const after = owner[row].find((each, index) => each && index > at);
          changed = Boolean(before?.changed && after && before.index === after.index);
        }
        const last = runs[runs.length - 1];
        if (last && last.changed === changed) last.text += line[at];
        else runs.push({ text: line[at], changed });
      }
      return runs;
    })
    // A blank line holds no wording to compare.
    .filter((runs) => runs.some((run) => run.text.trim() !== ""));
}

/**
 * The reworded passages: one per hunk, each side a list of lines, each line a
 * list of `{text, changed}` runs. `diff` is git's porcelain word diff, which
 * says which words changed, and `plain` the same diff without --word-diff,
 * which gives each side's lines exactly. Porcelain alone cannot: between
 * shared words it prints only the new side's spaces and line breaks, so a
 * word run only the old side has loses the space before it, and an old line
 * the new side breaks in several would be split in its places.
 */
export function parsePorcelain(diff, plain) {
  const words = hunksOf(diff);
  const exact = hunksOf(plain);
  if (words.length !== exact.length) throw new Error("the word diff and the line diff hold different hunks");
  const passages = words.map((hunk, index) => {
    const lines = exact[index];
    if (lines.path !== hunk.path || lines.header !== hunk.header) {
      throw new Error(`the line diff has ${lines.path} ${lines.header} where the word diff has ${hunk.path} ${hunk.header}`);
    }
    const side = (sign) => lines.lines.filter((line) => line[0] === sign).map((line) => line.slice(1));
    const where = `${hunk.path} ${hunk.header}`;
    return {
      path: hunk.path,
      oldStart: hunk.oldStart,
      newStart: hunk.newStart,
      before: markLines(side("-"), hunk.lines.filter((line) => line[0] === " " || line[0] === "-"), "-", where),
      after: markLines(side("+"), hunk.lines.filter((line) => line[0] === " " || line[0] === "+"), "+", where),
    };
  });
  return passages.filter((each) => each.before.length > 0 || each.after.length > 0);
}

/** The passages between two versions of the named paths, read from git in `cwd`. */
export function wordingChange({ cwd, base, head = "HEAD", paths }) {
  if (paths.length === 0) throw new Error("name the rule files to compare after --");
  const versions = base ? [base, head] : ["HEAD"];
  const diff = (...options) =>
    execFileSync(
      "git",
      [
        "-c",
        "core.quotepath=false",
        "diff",
        "--no-color",
        "--no-ext-diff",
        "--no-renames",
        "--unified=0",
        ...options,
        ...versions,
        "--",
        ...paths,
      ],
      { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
    );
  // Words are runs of non-space, as git splits them by default. Naming the
  // regex keeps a diff.wordRegex setting or a diff driver's own from counting
  // other characters as the space between words, which the lines would then
  // not match.
  return parsePorcelain(diff("--word-diff=porcelain", "--word-diff-regex=[^[:space:]]+"), diff());
}

const escape = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The characters a text takes in the saved story, which is JSON. */
const saved = (text) => JSON.stringify(text).length;

/** At most `max` characters from the start of a text, ending at a word's end where one is in reach. */
function head(text, max) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const words = /\s/.test(text[max]) ? cut : cut.replace(/\S+$/, "");
  // Half an emoji is no character: a cut between its two code units drops both.
  return words.trim() ? words.trimEnd() : cut.replace(/[\uD800-\uDBFF]$/, "");
}

/** The same from the end of a text. */
function tail(text, max) {
  if (text.length <= max) return text;
  const cut = text.slice(-max);
  const words = /\s/.test(text[text.length - max - 1]) ? cut : cut.replace(/^\S+/, "");
  return words.trim() ? words.trimStart() : cut.replace(/^[\uDC00-\uDFFF]/, "");
}

function drawSide(lines, side, mark, absent) {
  const words = lines
    .map((runs) =>
      runs.map((run) => (run.changed ? `<${mark}>${escape(run.text)}</${mark}>` : escape(run.text))).join(""),
    )
    .join("\n");
  return (
    `<div data-inf-wording-side="${side}"><p class="inf-quote-k">${side === "before" ? "Before" : "After"}</p>` +
    (lines.length > 0 ? `<blockquote>${words}</blockquote></div>` : `<p class="inf-muted">${absent}</p></div>`)
  );
}

const where = (passage) =>
  `${passage.path} line ${passage.after.length > 0 ? passage.newStart : passage.oldStart}`;

const drawPassage = (passage) =>
  `<figure data-inf-wording><figcaption class="inf-mono">${escape(where(passage))}</figcaption>` +
  drawSide(passage.before, "before", "del", "Not there before") +
  drawSide(passage.after, "after", "ins", "Removed") +
  "</figure>\n";

const note = (words) => `<p class="inf-muted">${words}</p>\n`;

/** A passage whose long unchanged stretches keep only the words beside a change. */
function shortened(passage) {
  const side = (lines) =>
    lines.map((runs) =>
      runs.map((run) =>
        run.changed || run.text.length <= UNCHANGED_MAX
          ? run
          : { ...run, text: `${head(run.text, UNCHANGED_MAX / 2)} … ${tail(run.text, UNCHANGED_MAX / 2)}` },
      ),
    );
  return { ...passage, before: side(passage.before), after: side(passage.after) };
}

/** A passage with at most `max` characters of each side. */
function cut(passage, max) {
  const side = (lines) => {
    const kept = [];
    let room = max;
    for (const runs of lines) {
      const line = [];
      kept.push(line);
      for (const run of runs) {
        if (run.text.length > room) {
          if (room > 0) line.push({ ...run, text: head(run.text, room) });
          line.push({ text: " …", changed: false });
          return kept;
        }
        line.push(run);
        room -= run.text.length;
      }
    }
    return kept;
  };
  return { ...passage, before: side(passage.before), after: side(passage.after) };
}

/**
 * The card's section body, a wording figure per passage, in at most `room`
 * characters of the saved story. A change too large to quote whole loses the
 * middle of its long unchanged stretches first; past that the body holds the
 * passages from the first that fit, the last of them cut, and says so.
 */
export function drawCard(passages, room = SECTION_MAX - TEXT_ROOM) {
  const whole = passages.map(drawPassage).join("");
  if (saved(whole) <= room) return whole;
  const short = passages.map(shortened);
  const lead = note("… stands for wording that did not change.");
  const body = lead + short.map(drawPassage).join("");
  if (saved(body) <= room) return body;

  const rest = (count) =>
    note(
      `The change is too large to quote whole here: ${count === 1 ? "1 passage is" : `${count} passages are`} cut or left out, and its file diff holds every one.`,
    );
  let left = room - saved(lead) - saved(rest(passages.length));
  let kept = lead;
  let at = 0;
  for (; at < short.length; at += 1) {
    const drawn = drawPassage(short[at]);
    if (saved(drawn) > left) break;
    kept += drawn;
    left -= saved(drawn);
  }
  // The most of the next passage that fits, by halves: marks and escapes make
  // its drawn size differ from its count of characters.
  let fits = "";
  for (let low = 1, high = left; low <= high; ) {
    const middle = Math.floor((low + high) / 2);
    const drawn = drawPassage(cut(short[at], middle));
    if (saved(drawn) <= left) {
      fits = drawn;
      low = middle + 1;
    } else high = middle - 1;
  }
  return kept + fits + rest(short.length - at);
}

const plain = (runs) => runs.map((run) => run.text).join("");

/** A line in as many as TEXT_LINE_MAX makes of it, each with its sign, broken between words. */
function wrapped(sign, text) {
  const lines = [];
  let rest = text;
  while (rest.length >= TEXT_LINE_MAX) {
    const line = head(rest, TEXT_LINE_MAX - 1);
    lines.push(sign + line);
    rest = rest.slice(line.length).trimStart();
  }
  if (rest) lines.push(sign + rest);
  return lines;
}

/**
 * The pull request's lines: one diff block, old lines `-` and new lines `+`,
 * within the story's TEXT_LINES_MAX and TEXT_LINE_MAX and at most `room`
 * characters of the saved story, the last line saying what it left out.
 */
export function pullRequestLines(passages, room = TEXT_ROOM) {
  const body = passages.flatMap((passage) => [
    [`@@ ${where(passage)} @@`],
    ...passage.before.map((runs) => wrapped("-", plain(runs))),
    ...passage.after.map((runs) => wrapped("+", plain(runs))),
  ]);
  // The fence outruns every backtick run in the rule text, which quotes code.
  const longest = body
    .flat()
    .flatMap((line) => line.match(/`+/g) ?? [])
    .reduce((most, run) => Math.max(most, run.length), 0);
  const fence = "`".repeat(Math.max(3, longest + 1));
  const block = (lines) => [`${fence}diff`, ...lines, fence];
  // The story saves each line as escaped Markdown with a blank line between two.
  const fits = (lines) =>
    lines.length <= TEXT_LINES_MAX && saved(lines.map(presentationMarkdownText).join("\n\n")) <= room;
  const all = block(body.flat());
  if (fits(all)) return all;
  let answer;
  const kept = [];
  let whole = 0;
  for (const lines of body) {
    for (const [index, line] of lines.entries()) {
      kept.push(line);
      const left = body.length - whole - (index === lines.length - 1 ? 1 : 0);
      const next = [
        ...block(kept),
        `${left} more line${left === 1 ? "" : "s"} of reworded passages ${left === 1 ? "is" : "are"} in this change's file diff.`,
      ];
      if (!fits(next)) return answer;
      answer = next;
    }
    whole += 1;
  }
  return answer;
}

/** What the section holds: the card's body, and the pull request's lines in the room the body leaves. */
export function drawSection(passages) {
  const body = drawCard(passages);
  return { body, text: pullRequestLines(passages, SECTION_MAX - saved(body)) };
}

function main() {
  const { values, positionals } = parseArgs({
    options: { base: { type: "string" }, head: { type: "string" }, out: { type: "string" } },
    allowPositionals: true,
  });
  if (!values.out) throw new Error("name the section body file with --out");
  if (values.head && !values.base) throw new Error("--head needs --base");
  const passages = wordingChange({
    cwd: process.cwd(),
    base: values.base,
    head: values.head,
    paths: positionals,
  });
  if (passages.length === 0) throw new Error("the named files hold no reworded passage");
  const body = resolve(values.out);
  const section = drawSection(passages);
  writeFileSync(body, section.body);
  process.stdout.write(
    `${JSON.stringify({ title: TITLE, place: "before-after", body, text: section.text }, null, 2)}\n`,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (caught) {
    process.stderr.write(`wording-change: ${caught instanceof Error ? caught.message : String(caught)}\n`);
    process.exitCode = 1;
  }
}
