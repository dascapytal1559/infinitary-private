// biome-ignore-all lint/suspicious/noArrayIndexKey: each list is rebuilt whole from its source, so a place is its identity.
import { Fragment, type ReactNode } from "react";

/**
 * A rule's body (docs/knowledge.md, "A readable rule and its full record") or
 * a runbook's guide (docs/runbooks.md, "In Settings"), drawn: headings,
 * paragraphs, bulleted and numbered lists, quotes, code blocks, **bold**,
 * `code` and tables. Every character of the source becomes a text node or one
 * of those elements, so HTML in a body shows as the text it is, and a mark
 * that does not pair stays as written.
 */

type Inline =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "bold"; children: Inline[] };

/** An item's lines and the lists inside it, in the order the source has them. */
type Item = { value: number | null; body: (string | Block)[] };

type Block =
  | { type: "heading"; level: number; text: string }
  | { type: "paragraph"; lines: string[] }
  | { type: "list"; ordered: boolean; items: Item[] }
  | { type: "quote"; blocks: Block[] }
  | { type: "code"; text: string }
  | { type: "table"; head: string[]; rows: string[][] };

/**
 * A heading line: up to three spaces, one to six `#`, then its words, with
 * any closing run of `#` after a space left off, as CommonMark reads it.
 */
const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
/** A list line: its indent, its marker (a bullet, or a number and its dot) and its words. */
const ITEM = /^([ \t]*)(?:[-*]|(0|[1-9][0-9]{0,8})\.)[ \t]+(.*)$/;
/** The line under a table's head: cells of dashes, each with optional colons. */
const RULE = /^\|?(?:[ \t]*:?-+:?[ \t]*\|)*[ \t]*:?-+:?[ \t]*\|?$/;

/** A line that opens a code block: its indent, its run of marks and, after them, its language. */
const FENCE = /^([ \t]*)(`{3,}|~{3,})[^`]*$/;
/**
 * A quote's line. The marks of a quote inside a quote come off together: each
 * level would otherwise nest a call and an element, and a guide someone else
 * wrote could hold enough of them to run the window out of stack.
 */
const QUOTE = /^ {0,3}>(?: {0,4}>)* ?(.*)$/;
/** The first line inside front matter: a key and its colon. */
const KEY = /^[\w-]+:(?:\s|$)/;

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

/** A table row's cells: split on each `|` that is neither escaped nor inside code. */
function cells(line: string): string[] {
  const out: string[] = [];
  let cell = "";
  let code = false;
  const row = line.trim();
  for (let i = 0; i < row.length; i += 1) {
    const at = row[i] as string;
    if (at === "\\" && row[i + 1] === "|") {
      cell += "|";
      i += 1;
      continue;
    }
    if (at === "`") code = !code && row.indexOf("`", i + 1) > i;
    if (at === "|" && !code) {
      out.push(cell.trim());
      cell = "";
      continue;
    }
    cell += at;
  }
  out.push(cell.trim());
  // The pipes that open and close a row hold no cell.
  if (row.startsWith("|")) out.shift();
  if (out.length > 1 && out[out.length - 1] === "" && row.endsWith("|")) out.pop();
  return out;
}

function startsTable(lines: readonly string[], at: number): boolean {
  const head = lines[at]?.trim() ?? "";
  const rule = lines[at + 1]?.trim() ?? "";
  return head.startsWith("|") && rule.includes("|") && RULE.test(rule);
}

/** The code block that opens at `at`, less its opening line's indent, or null where none opens and closes. */
function fenced(lines: readonly string[], at: number): { block: Block; next: number } | null {
  const open = FENCE.exec(lines[at] ?? "");
  if (!open) return null;
  const marks = open[2] as string;
  const close = lines.findIndex((line, index) => {
    const run = line.trim();
    return index > at && run.length >= marks.length && run === marks[0]?.repeat(run.length);
  });
  if (close < 0) return null;
  const indent = (open[1] as string).length;
  const text = lines
    .slice(at + 1, close)
    .map((line) => line.slice(Math.min(indent, indentOf(line))))
    .join("\n");
  return { block: { type: "code", text }, next: close + 1 };
}

/** The keys a skill's file opens with, between two `---` lines, kept as written. */
function frontMatter(lines: readonly string[]): { block: Block; next: number } | null {
  if (lines[0]?.trimEnd() !== "---" || !KEY.test(lines[1] ?? "")) return null;
  const close = lines.findIndex((line, index) => index > 0 && line.trimEnd() === "---");
  if (close < 0) return null;
  return { block: { type: "code", text: lines.slice(1, close).join("\n") }, next: close + 1 };
}

/** The list that begins at `from`, with each more deeply indented list inside its item. */
function list(
  lines: readonly string[],
  from: number,
  joined: boolean,
): { block: Block; next: number } {
  const first = ITEM.exec(lines[from] as string) as RegExpExecArray;
  const indent = (first[1] as string).length;
  const ordered = first[2] !== undefined;
  const items: Item[] = [];
  let at = from;
  while (at < lines.length) {
    const line = lines[at] as string;
    const found = ITEM.exec(line);
    const item = items[items.length - 1];
    if (found && (found[1] as string).length === indent && (found[2] !== undefined) === ordered) {
      items.push({
        value: found[2] === undefined ? null : Number(found[2]),
        body: [found[3] as string],
      });
      at += 1;
    } else if (item && found && (found[1] as string).length > indent) {
      const inner = list(lines, at, joined);
      item.body.push(inner.block);
      at = inner.next;
    } else if (item && !found && line.trim() && indentOf(line) > indent) {
      const code = fenced(lines, at);
      const last = item.body.length - 1;
      if (code) item.body.push(code.block);
      else if (joined && typeof item.body[last] === "string") item.body[last] += ` ${line.trim()}`;
      else item.body.push(line.trim());
      at = code?.next ?? at + 1;
    } else break;
  }
  return { block: { type: "list", ordered, items }, next: at };
}

export function blocks(source: string, joined = false): Block[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const out: Block[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length)
      out.push({ type: "paragraph", lines: joined ? [paragraph.join(" ")] : paragraph });
    paragraph = [];
  };
  let at = 0;
  while (at < lines.length) {
    const line = lines[at] as string;
    const heading = HEADING.exec(line);
    const code = at === 0 ? (frontMatter(lines) ?? fenced(lines, at)) : fenced(lines, at);
    if (!line.trim()) {
      flush();
      at += 1;
    } else if (code) {
      flush();
      out.push(code.block);
      at = code.next;
    } else if (QUOTE.test(line)) {
      flush();
      const quoted: string[] = [];
      for (let found = QUOTE.exec(line); found; found = QUOTE.exec(lines[at] ?? "")) {
        quoted.push(found[1] as string);
        at += 1;
      }
      out.push({ type: "quote", blocks: blocks(quoted.join("\n"), joined) });
    } else if (heading?.[2]) {
      flush();
      out.push({ type: "heading", level: (heading[1] as string).length, text: heading[2] });
      at += 1;
    } else if (ITEM.test(line)) {
      flush();
      const found = list(lines, at, joined);
      out.push(found.block);
      at = found.next;
    } else if (startsTable(lines, at)) {
      flush();
      const head = cells(line);
      const rows: string[][] = [];
      at += 2;
      while (at < lines.length && (lines[at] as string).trim().startsWith("|")) {
        rows.push(cells(lines[at] as string));
        at += 1;
      }
      out.push({ type: "table", head, rows });
    } else {
      paragraph.push(line.trim());
      at += 1;
    }
  }
  flush();
  return out;
}

/** Code spans first, then bold around what is left; anything unpaired is text. */
export function inline(source: string): Inline[] {
  const parts: Inline[] = [];
  const code = /`([^`]+)`/g;
  let last = 0;
  for (const found of source.matchAll(code)) {
    parts.push({ type: "text", text: source.slice(last, found.index) });
    parts.push({ type: "code", text: found[1] as string });
    last = found.index + found[0].length;
  }
  parts.push({ type: "text", text: source.slice(last) });
  return bolded(parts.filter((part) => part.type !== "text" || part.text));
}

/** Pair `**` marks across text parts; the code between a pair goes inside the bold. */
function bolded(parts: Inline[]): Inline[] {
  const tokens: (Inline | { type: "mark" })[] = [];
  for (const part of parts) {
    if (part.type !== "text") tokens.push(part);
    else
      part.text.split("**").forEach((text, index) => {
        if (index > 0) tokens.push({ type: "mark" });
        if (text) tokens.push({ type: "text", text });
      });
  }
  const out: Inline[] = [];
  for (let at = 0; at < tokens.length; at += 1) {
    const token = tokens[at] as Inline | { type: "mark" };
    if (token.type !== "mark") {
      out.push(token);
      continue;
    }
    const close = tokens.findIndex((next, index) => index > at && next.type === "mark");
    const inside = tokens.slice(at + 1, close) as Inline[];
    if (close < 0 || inside.length === 0) out.push({ type: "text", text: "**" });
    else {
      out.push({ type: "bold", children: inside });
      at = close;
    }
  }
  return out;
}

/** How a run of plain text is drawn, such as with its task keys linked. */
type Say = (text: string) => ReactNode;

function drawn(parts: readonly Inline[], say: Say): ReactNode[] {
  return parts.map((part, index) => {
    if (part.type === "text") return <Fragment key={index}>{say(part.text)}</Fragment>;
    if (part.type === "code") return <code key={index}>{part.text}</code>;
    return <strong key={index}>{drawn(part.children, say)}</strong>;
  });
}

/** Lines kept apart as the source wrote them. */
function spoken(lines: readonly string[], say: Say): ReactNode[] {
  return lines.flatMap((line, index) => [
    ...(index > 0 ? [<br key={`br${index}`} />] : []),
    <Fragment key={index}>{drawn(inline(line), say)}</Fragment>,
  ]);
}

function content(body: Item["body"], say: Say): ReactNode[] {
  const out: ReactNode[] = [];
  let lines: string[] = [];
  const flush = () => {
    if (lines.length) out.push(<Fragment key={out.length}>{spoken(lines, say)}</Fragment>);
    lines = [];
  };
  for (const part of body) {
    if (typeof part === "string") lines.push(part);
    else {
      flush();
      out.push(block(part, out.length, say));
    }
  }
  flush();
  return out;
}

/**
 * The rule's title is the inspector's h3, so a body's first level is h4;
 * HTML stops at h6, so the third level and deeper share it.
 */
const HEADINGS = ["h4", "h5", "h6"] as const;

function block(node: Block, key: number, say: Say): ReactNode {
  if (node.type === "heading") {
    const Tag = HEADINGS[Math.min(node.level, HEADINGS.length) - 1] as (typeof HEADINGS)[number];
    return <Tag key={key}>{drawn(inline(node.text), say)}</Tag>;
  }
  if (node.type === "paragraph") return <p key={key}>{spoken(node.lines, say)}</p>;
  if (node.type === "code")
    return (
      <pre key={key}>
        <code>{node.text}</code>
      </pre>
    );
  if (node.type === "quote")
    return (
      <blockquote key={key}>{node.blocks.map((inner, at) => block(inner, at, say))}</blockquote>
    );
  if (node.type === "table") {
    const width = Math.max(node.head.length, ...node.rows.map((row) => row.length));
    const across = [...Array(width).keys()];
    return (
      <table key={key}>
        <thead>
          <tr>
            {across.map((column) => (
              <th key={column}>{drawn(inline(node.head[column] ?? ""), say)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {node.rows.map((row, index) => (
            <tr key={index}>
              {across.map((column) => (
                <td key={column}>{drawn(inline(row[column] ?? ""), say)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  const items = node.items.map((item, index) => (
    <li key={index} {...(item.value === null ? {} : { value: item.value })}>
      {content(item.body, say)}
    </li>
  ));
  return node.ordered ? <ol key={key}>{items}</ol> : <ul key={key}>{items}</ul>;
}

export function Markdown({
  source,
  say = (text) => text,
  joined = false,
}: {
  source: string;
  say?: Say;
  /**
   * For words written as a file, such as a guide, whose lines break where
   * their author's editor wrapped them: a paragraph's or an item's lines run
   * on. A rule's lines stay apart, as its writer typed them.
   */
  joined?: boolean;
}) {
  return (
    <div className="fm-kb-md">{blocks(source, joined).map((node, at) => block(node, at, say))}</div>
  );
}
