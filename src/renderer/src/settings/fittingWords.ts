let pen: CanvasRenderingContext2D | null | undefined;

/**
 * The first of `wordings` that fits on one line of `node`, or the last when
 * none does. The node is a block, so its own words never size it.
 */
export function fittingWords(node: HTMLElement, wordings: readonly string[]): string {
  const [whole = ""] = wordings;
  pen ??= document.createElement("canvas").getContext("2d");
  const room = node.clientWidth;
  if (!pen || room === 0) return whole;
  const style = getComputedStyle(node);
  pen.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  pen.letterSpacing = style.letterSpacing === "normal" ? "0px" : style.letterSpacing;
  const fits = (words: string) => (pen?.measureText(words).width ?? 0) <= room;
  return wordings.find(fits) ?? wordings.at(-1) ?? whole;
}
