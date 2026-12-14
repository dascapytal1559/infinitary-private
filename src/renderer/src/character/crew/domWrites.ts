import type { Rgb } from "./crewmate";

/** Writes a style only when it changed, since the loop writes every frame. */
export function writeStyle(element: HTMLElement, property: string, value: string): void {
  if (element.style.getPropertyValue(property) !== value)
    element.style.setProperty(property, value);
}

export function parseRgb(color: string, fallback: Rgb): Rgb {
  const c = color.trim();
  if (c[0] === "#" && c.length >= 7) {
    const n = Number.parseInt(c.slice(1, 7), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const m = c.match(/[\d.]+/g);
  return m && m.length >= 3 ? [Number(m[0]), Number(m[1]), Number(m[2])] : fallback;
}
