import { type DomNode, ELEMENT_TYPES, NON_COPY } from "./cardHeadings";
import { LINE_TAGS, MUTED_CLASS, OPTION_BREAK, OWN_MARK } from "./cardOptionMarks";

/** The host's reading of an option's words from saved markup, by the rule cardOptionMarks.ts owns. */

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

/** The words of an option's label, or of anything in it, a line starting at each node `breaks` names. */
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
