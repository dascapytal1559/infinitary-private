import { type DomNode, ELEMENT_TYPES, NON_COPY } from "./cardHeadings";

/**
 * An option's words as one line, the way a saved answer keeps them
 * (`CardAnswer.labels`): its label's text, with a mark between its title and
 * the description under it, which a line break or a block showed on the card
 * and plain text would run together ("each go cardElon's answer").
 *
 * The rule's one home. The card's own frame reads a pick from its live
 * document (`words` in plugins/frameFormScript.ts), where a card's style can
 * set any element on a line of its own; everything the host reads from saved
 * markup comes through `optionLine`. Both take the tags and marks below.
 */

/** Between two lines of an option's words, in every language. */
export const OPTION_BREAK = " · ";

/** A line opening with a mark of its author's own, such as `· no change` or `(as built)`, takes no second one. */
export const OWN_MARK = /^[·(]/;

/**
 * Tags that start a line in an option's label: a line break, a block, or a
 * `<small>`, which authors set as a block with a style of their own that
 * saved markup cannot show. A tradeoff chart ends an option's title at them.
 */
export const LINE_TAGS =
  /^(?:br|small|p|div|ul|ol|li|dl|dt|dd|table|blockquote|pre|figure|figcaption|details|section|article|aside|header|footer|nav|hr|h[1-6])$/i;

/** The app's class for secondary words, which an author gives a description written on its title's own line. */
export const MUTED_CLASS = "inf-muted";

type Labelled = DomNode & { attribs?: Record<string, string> };

function startsLine(node: Labelled): boolean {
  return (
    LINE_TAGS.test(node.name ?? "") ||
    (node.attribs?.class ?? "").split(/\s+/).includes(MUTED_CLASS)
  );
}

/** Lines of an option's words as one, each blank one dropped. */
export function joinOptionLines(lines: readonly string[]): string {
  return lines
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line !== "")
    .reduce((said, line) => (said && said + (OWN_MARK.test(line) ? " " : OPTION_BREAK)) + line, "");
}

/** The words of an option's label, or of anything in it, read from saved markup. */
export function optionLine(
  label: DomNode,
  breaks: (node: DomNode) => boolean = startsLine,
): string {
  const lines = [""];
  const read = (node: DomNode): void => {
    for (const child of node.children ?? []) {
      if (child.type === "text") lines[lines.length - 1] += child.data ?? "";
      if (!ELEMENT_TYPES.has(child.type) || NON_COPY.has(child.name?.toLowerCase() ?? "")) continue;
      const line = breaks(child);
      if (line) lines.push("");
      read(child);
      if (line) lines.push("");
    }
  };
  read(label);
  return joinOptionLines(lines);
}
