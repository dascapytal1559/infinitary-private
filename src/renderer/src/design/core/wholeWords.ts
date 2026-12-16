import { useCallback, useLayoutEffect, useState } from "react";

/**
 * Words cut after a whole word (docs/composer.md "The last turn"): text too
 * long for its lines ends on the last whole word that fits beside the
 * ellipsis, never part way through one. The phone keeps the same rule
 * (`WholeWords` in the phone's kit). The node keeps all its words, for a
 * reader, a copy and a rest label.
 *
 * On one line the browser draws the ellipsis (`text-overflow: ellipsis`):
 * the cut only narrows the node to the words it shows, the ellipsis and half
 * the next character, so the browser's own ellipsis falls right after the
 * last whole word. A first word too wide for the line keeps the browser's
 * cut, part way through it.
 *
 * On more lines narrowing would rewrap every line, and Chromium's own
 * `-webkit-line-clamp` cuts part way through a word. So the words wrap as
 * they would whole, a clip hides what follows the cut, and the node's
 * `data-cut` asks its stylesheet to draw the ellipsis at `--cut-x` and
 * `--cut-y`.
 */

/** No-break spaces join their words, so a cut never falls before one. */
const BREAKING_SPACE = /[^\S   ]/;
const ELLIPSIS = "…";
/** Layout lengths are 1/64 px; a text that fits measures within that of its box. */
const LAYOUT_UNIT_PX = 1 / 64;

const segmenter =
  typeof Intl === "object" && typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter(undefined, { granularity: "word" })
    : null;

/**
 * Where a line of `words` may be cut, as ascending offsets: before a space
 * that ends a word, and between two words of a script written without
 * spaces, where one word starts as the last ends.
 */
export function wordEnds(words: string): number[] {
  const ends = new Set<number>();
  for (let at = 1; at < words.length; at++) {
    if (BREAKING_SPACE.test(words.charAt(at)) && !/\s/.test(words.charAt(at - 1))) ends.add(at);
  }
  let previous: { end: number; word: boolean } | null = null;
  for (const piece of segmenter?.segment(words) ?? []) {
    const word = piece.isWordLike === true;
    if (word && previous?.word && previous.end === piece.index) ends.add(piece.index);
    previous = { end: piece.index + piece.segment.length, word };
  }
  return [...ends].sort((a, b) => a - b);
}

let pen: CanvasRenderingContext2D | null | undefined;

function ellipsisWidth(node: HTMLElement): number {
  pen ??= document.createElement("canvas").getContext("2d");
  if (!pen) return 0;
  const style = getComputedStyle(node);
  pen.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  pen.letterSpacing = style.letterSpacing === "normal" ? "0em" : style.letterSpacing;
  return pen.measureText(ELLIPSIS).width;
}

/** The offset after the character that starts at `at`, a pair of surrogates whole. */
function nextCharacter(words: string, at: number): number {
  const code = words.codePointAt(at) ?? 0;
  return at + (code > 0xffff ? 2 : 1);
}

function clearCut(node: HTMLElement): void {
  node.style.maxWidth = "";
  node.style.clipPath = "";
  node.style.removeProperty("--cut-x");
  node.style.removeProperty("--cut-y");
  delete node.dataset.cut;
}

/**
 * Narrows `node` to the last whole word that fits beside the ellipsis, or
 * leaves it whole when every word fits or the first is too wide. The node's
 * one child is its text, and its box is laid out one line, cut by its own
 * width (`overflow: hidden`, `white-space: nowrap`).
 */
function cutLine(node: HTMLElement, text: Text, range: Range): void {
  // Measured with nothing cut, so the range reads each character where it lies.
  node.style.textOverflow = "clip";
  try {
    const room = node.getBoundingClientRect().width;
    if (!(room > 0)) return;
    const widthTo = (end: number) => {
      range.setStart(text, 0);
      range.setEnd(text, end);
      return range.getBoundingClientRect().width;
    };
    if (widthTo(text.length) <= room + LAYOUT_UNIT_PX) return;
    const ends = wordEnds(text.data);
    const ellipsis = ellipsisWidth(node);
    // How many cuts fit: the widths only grow along the line.
    let low = 0;
    let high = ends.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (widthTo(ends[middle] ?? 0) + ellipsis <= room) low = middle + 1;
      else high = middle;
    }
    const end = ends[low - 1];
    if (end === undefined) return;
    const shown = widthTo(end);
    const next = widthTo(nextCharacter(text.data, end)) - shown;
    node.style.maxWidth = `${shown + ellipsis + next / 2}px`;
  } finally {
    node.style.textOverflow = "";
  }
}

/**
 * Cuts wrapped text after the last whole word that fits beside the ellipsis
 * within `maxLines`, or part way through a first word no line can hold, and
 * returns the lines it shows. The node's box wraps the text and is no taller
 * than `maxLines` (`overflow: hidden`).
 */
function cutLines(node: HTMLElement, text: Text, range: Range, maxLines: number): number {
  const style = getComputedStyle(node);
  const height = Number.parseFloat(style.lineHeight);
  const box = node.getBoundingClientRect();
  if (!(box.width > 0) || !(height > 0)) return 1;
  const lines = Math.max(1, Math.round(node.scrollHeight / height));
  if (lines <= maxLines) return lines;
  const rtl = style.direction === "rtl";
  const ellipsis = ellipsisWidth(node);
  /** The line the character before `end` is on, and how far along it that character ends. */
  const at = (end: number) => {
    range.setStart(text, end - 1);
    range.setEnd(text, end);
    const rect = range.getBoundingClientRect();
    return {
      line: Math.floor((rect.top + rect.height / 2 - box.top) / height),
      reach: rtl ? box.right - rect.left : rect.right - box.left,
    };
  };
  const fits = (end: number) => {
    const { line, reach } = at(end);
    return line < maxLines && reach + ellipsis <= box.width + LAYOUT_UNIT_PX;
  };
  let end = wordEnds(text.data).findLast(fits);
  if (end === undefined) {
    end = text.length;
    while (end > 1 && !fits(end)) end--;
  }
  const { line, reach } = at(end);
  const top = line * height;
  const stop = reach + ellipsis;
  const x = (along: number) => `${rtl ? box.width - along : along}px`;
  const from = x(0);
  const to = x(box.width);
  // i18n-exempt: a CSS shape, not words.
  node.style.clipPath = `polygon(${from} 0px, ${to} 0px, ${to} ${top}px, ${x(stop)} ${top}px, ${x(stop)} ${top + height}px, ${from} ${top + height}px)`;
  node.style.setProperty("--cut-x", `${rtl ? box.width - stop : reach}px`);
  node.style.setProperty("--cut-y", `${top}px`);
  node.dataset.cut = "";
  return maxLines;
}

/**
 * Cuts `node`'s one text to `maxLines` lines at a whole word, and returns
 * the lines it shows.
 */
export function cutAtWholeWord(node: HTMLElement, maxLines = 1): number {
  clearCut(node);
  const text = node.firstChild;
  if (!(text instanceof Text) || text !== node.lastChild || !text.data) return 1;
  const range = document.createRange();
  if (typeof range.getBoundingClientRect !== "function") return 1;
  if (maxLines > 1) return cutLines(node, text, range, maxLines);
  cutLine(node, text, range);
  return 1;
}

/**
 * Keeps a node cut at a whole word as its words, its box's width, its line
 * limit or the type's loaded font change, and says how many lines it shows.
 * `frame` names the ancestor whose width bounds the text and which the words
 * never size, such as the lane a row sits in; it is watched for width, so
 * the cut follows the window and anything beside it.
 */
export function useWholeWords(
  text: string | undefined,
  frame: string,
  maxLines = 1,
): { ref: (node: HTMLElement | null) => void; lines: number } {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [lines, setLines] = useState(1);
  const ref = useCallback((next: HTMLElement | null) => setNode(next), []);
  useLayoutEffect(() => {
    if (!node || !text) {
      setLines(1);
      return;
    }
    const cut = () => setLines(cutAtWholeWord(node, maxLines));
    cut();
    const bound = node.closest(frame);
    const observer = typeof ResizeObserver === "function" && bound ? new ResizeObserver(cut) : null;
    if (bound) observer?.observe(bound);
    // Wrapped words also break anew when something beside them leaves their
    // row. A cut never resizes a wrapped node, so watching it cannot loop.
    if (maxLines > 1) observer?.observe(node);
    document.fonts?.addEventListener("loadingdone", cut);
    return () => {
      observer?.disconnect();
      document.fonts?.removeEventListener("loadingdone", cut);
      clearCut(node);
    };
  }, [node, text, frame, maxLines]);
  return { ref, lines };
}
