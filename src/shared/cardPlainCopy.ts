import { parseDocument } from "htmlparser2";
import { type DomNode, ELEMENT_TYPES, NON_COPY } from "./cardHeadings.ts";

const PLAIN_TAGS = new Set([
  "p",
  "ul",
  "ol",
  "li",
  "dl",
  "dt",
  "dd",
  "blockquote",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "a",
  "span",
  "div",
  "strong",
  "em",
  "b",
  "i",
  "small",
  "br",
  "hr",
  "mark",
  "kbd",
  "code",
  "details",
  "summary",
  "button",
]);

const COPY_BREAKS = new Set([
  "p",
  "ul",
  "ol",
  "li",
  "dl",
  "dt",
  "dd",
  "blockquote",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "div",
  "br",
  "hr",
  "details",
  "summary",
]);

/** A text-only body whose visible copy is shorter than this is a short note. */
export const NARROW_COPY_LIMIT = 600;

type Node = DomNode & { attribs?: Record<string, string> };

/**
 * The visible copy of a text-only body, folded details left out; null when a
 * tag is unknown, visual or a control, so the body is not plain copy.
 */
export function plainCopy(body: string): string | null {
  const document = parseDocument(body, { decodeEntities: true });
  let plain = true;
  const copy: string[] = [];
  const walk = (nodes: Node[], visible = true): void => {
    for (const node of nodes) {
      if (node.type === "text") {
        if (visible) copy.push(node.data ?? "");
        continue;
      }
      if (!ELEMENT_TYPES.has(node.type)) continue;
      const name = node.name?.toLowerCase() ?? "";
      if (!PLAIN_TAGS.has(name)) plain = false;
      if (NON_COPY.has(name)) continue;
      if (visible && COPY_BREAKS.has(name)) copy.push(" ");
      if (name === "details" && node.attribs?.open === undefined) {
        for (const child of node.children ?? []) {
          walk([child as Node], visible && child.name?.toLowerCase() === "summary");
        }
      } else walk((node.children ?? []) as Node[], visible);
      if (visible && COPY_BREAKS.has(name)) copy.push(" ");
    }
  };
  walk(document.children as unknown as Node[]);
  return plain ? copy.join("").replace(/\s+/g, " ").trim() : null;
}
