/**
 * The app's own lines in a card's thread, written by the core as host
 * messages so every view draws the same words.
 */

import type { CardMessage, RevisionTarget } from "./cards.ts";
import { FACT_GAP } from "./factGap";
import { formatNumber, listSeparators } from "./i18n/format.ts";
import * as m from "./i18n/messages.generated.ts";
import { type Said, said, wordedLine } from "./i18n/said.ts";

const REVISED_PREFIX = "revised: ";

/**
 * The line a revision wrote before it said what it changed
 * (`revisionLine` in the core): what a thread saved then reads.
 */
export function revisedLineWords(title: string): string {
  return `${REVISED_PREFIX}${title}`;
}

/**
 * Whether a host line is a revision's from before revisions kept their
 * change links, so it says its links are unavailable.
 */
export function isRevisedLine(text: string): boolean {
  return text.startsWith(REVISED_PREFIX);
}

/**
 * A host line's words in the reader's language: a revision's line saved as
 * "revised:" and its title names that title, as written, in the reader's
 * words; every other line reads as saved.
 */
export function hostLineShown(text: string): string {
  return isRevisedLine(text)
    ? m.cardRevisionLineSaved({ title: text.slice(REVISED_PREFIX.length) })
    : text;
}

/** A change link's region the app names by itself; a body link names a heading or a change. */
type NamedRegion = Exclude<RevisionTarget["region"], "body">;

/** The fact a change link to the title, the preview, the whole card or the buttons is worded from. */
export function regionLinkSaid(region: NamedRegion): Said {
  if (region === "title") return said("cardRevisionLinkTitle");
  if (region === "preview") return said("cardRevisionLinkPreview");
  if (region === "whole") return said("cardRevisionLinkWhole");
  return said("cardRevisionLinkButtons");
}

/** How many places a revision's line names before it counts the rest. */
export const REVISION_LINE_NAMED = 3;

/**
 * One run of a revision's line: the app's words, or the name of a place it
 * changed, which a view that draws links makes one.
 */
export type RevisionLinePart =
  | { kind: "words"; text: string }
  | { kind: "place"; text: string; target: RevisionTarget | undefined };

type RevisionLine = Pick<CardMessage, "text" | "said" | "revision">;

/**
 * A revision's line, each place it changed named once: what a decision asks
 * first (the title, the question, the choices), then the text and the
 * sections, three before a count of the rest unless `all`, then how many
 * parts went. Undefined for a line saved with no change links.
 *
 * The places come from the links; that the question changed, or that it and
 * its choices did not, is only in the line's fact, so a line saved before
 * lines kept one says neither.
 */
export function revisionLineParts(line: RevisionLine, all = false): RevisionLinePart[] | undefined {
  const { revision, said: fact } = line;
  if (!revision) return undefined;
  const named: RevisionLinePart[] = [];
  const place = (text: string, target?: RevisionTarget) => ({
    kind: "place" as const,
    text,
    target,
  });
  const region = (which: RevisionTarget["region"], text: string) => {
    const target = revision.targets.find((entry) => entry.region === which);
    if (target) named.push(place(text, target));
  };
  region("title", m.cardRevisionLineTitle());
  region("whole", m.cardRevisionLineCard());
  region("preview", m.cardRevisionLinePreview());
  if (asksNewQuestion(fact)) named.push(place(m.cardRevisionLineQuestion()));
  region("buttons", m.cardRevisionLineChoices());
  const body = revision.targets.filter((target) => target.region === "body");
  const [text, ...texts] = body.filter(isUnnamed);
  if (text) named.push(place(m.cardRevisionLineText(), text));
  for (const target of body) if (!isUnnamed(target)) named.push(place(sectionName(target), target));
  for (const [at, target] of texts.entries())
    named.push(place(m.cardRevisionLineTextNumbered({ number: formatNumber(at + 2) }), target));
  if (named.length === 0) named.push(place(m.cardRevisionLineCard()));

  const left = all ? 0 : Math.max(0, named.length - REVISION_LINE_NAMED);
  const items = left > 0 ? named.slice(0, REVISION_LINE_NAMED) : named;
  if (left > 0)
    items.push({ kind: "words", text: m.cardRevisionLineMore({ count: formatNumber(left) }) });

  const hole = "\uFFFC";
  const sentence =
    fact?.m === "cardRevisionLineQuiet"
      ? m.cardRevisionLineQuiet({ parts: hole })
      : m.cardRevisionLineChanged({ parts: hole });
  const [before = "", after = ""] = sentence.split(hole);
  const between = listSeparators(items.length);
  const gone =
    revision.removed > 0
      ? `${FACT_GAP}${m.cardRevisedPartsRemoved({ count: revision.removed })}`
      : "";
  const words = (text: string): RevisionLinePart[] => (text ? [{ kind: "words", text }] : []);
  return [
    ...words(before + (between[0] ?? "")),
    ...items.flatMap((item, at) => [
      item,
      ...words((between[at + 1] ?? "") + (at === items.length - 1 ? after + gone : "")),
    ]),
  ];
}

/** A change the app named by its place, under no heading or one with no words. */
function isUnnamed(target: RevisionTarget): boolean {
  return (
    target.said?.m === "cardRevisionLinkChange" || target.said?.m === "cardRevisionLinkBlankHeading"
  );
}

/** A heading in quotes as its author wrote it, numbered when it repeats. */
function sectionName(target: RevisionTarget): string {
  const { name, number } = target.said?.a ?? {};
  return typeof name === "string" && typeof number === "number"
    ? m.cardRevisionLineNamedNumbered({ name, number })
    : m.cardRevisionLineNamed({ name: target.label });
}

/** Whether a revision's fact lists the question (`saidList` keeps each listed name under its place). */
function asksNewQuestion(fact: Said | undefined): boolean {
  const parts = fact?.a?.parts;
  if (typeof parts !== "object" || !("m" in parts)) return false;
  return Object.entries(parts.a ?? {}).some(
    ([place, name]) => !place.includes(".") && name === "cardRevisionLineQuestion",
  );
}

/** A host line's words in the reader's language: a revision's as `revisionLineParts` words it, `all` or three. */
export function hostLineWords(line: RevisionLine, all = false): string {
  return (
    revisionLineParts(line, all)
      ?.map((part) => part.text)
      .join("") ?? (line.said ? wordedLine(line) : hostLineShown(line.text))
  );
}

/** One message of a thread as it is drawn, with the revision its writer made with it. */
export type ThreadEntry<Line> = { message: Line; change?: Line };

/**
 * A thread's lines as its messages: an answer and the revision it was
 * written with are one, the answer's own (`CardRevisionLinks.withReply`).
 */
export function threadEntries<Line extends Pick<CardMessage, "who" | "revision">>(
  lines: readonly Line[],
): ThreadEntry<Line>[] {
  const entries: ThreadEntry<Line>[] = [];
  let change: Line | undefined;
  for (const [at, message] of lines.entries()) {
    const next = lines[at + 1];
    if (message.revision?.withReply && (next?.who === "crewmate" || next?.who === "firstmate")) {
      change = message;
      continue;
    }
    entries.push(change ? { message, change } : { message });
    change = undefined;
  }
  return entries;
}

/**
 * The line naming the work a captain's reply under a card started
 * (INF-3071's plan, its second change; INF-3060 finding 5: three replies on
 * crewmate cards went to the first mate, and nothing in their threads said
 * what became of them). The first mate names the card when it starts the
 * work (`spawn_crewmate`'s `from_card`), and the window links the task's key
 * as it links every key it draws.
 */
export function startedLineWords(key: string, queued: boolean): string {
  return queued
    ? `Your first mate filed ${key} from your reply here. It starts when its wait ends.`
    : `Your first mate started ${key} from your reply here.`;
}

/**
 * The line saying the first mate passed on `count` of the captain's messages
 * to a task's crewmate, in the card's thread and beside the task's record.
 * `gist` is the first mate's own few words on what they said, shown as
 * written; without one the line says only that it was passed on.
 */
export function passedOnSaid(count: number, gist?: string): Said {
  if (count > 1)
    return gist
      ? said("cardThreadPassedOnSeveralGist", { count, gist })
      : said("cardThreadPassedOnSeveral", { count });
  return gist ? said("cardThreadPassedOnGist", { gist }) : said("cardThreadPassedOn");
}
