/**
 * A small computer, drawn as the stage draws its crew: a wireframe slab seen
 * from above, its corners marked, with a status light on its front. It
 * stands in the middle of each computer's own orbit so its crew circle
 * something (the captain's ask on INF-678, "draw a picture of the Mac Mini
 * and put it inside the Mac minis animation"). No device says what model it
 * is, so every computer is drawn as the same small desktop.
 */
const TOP = "M22 2 L41 9 L22 16 L3 9 Z";
const SIDES = "M3 9 V14 L22 21 L41 14 V9 M22 16 V21";
const CORNERS: ReadonlyArray<readonly [number, number]> = [
  [22, 2],
  [41, 9],
  [22, 16],
  [3, 9],
  [3, 14],
  [22, 21],
  [41, 14],
];

export function ComputerPicture() {
  return (
    <svg
      className="fm-computer-picture"
      viewBox="0 0 44 23"
      width="44"
      height="23"
      aria-hidden="true"
      focusable="false"
    >
      <path d={TOP} />
      <path d={SIDES} />
      {CORNERS.map(([x, y]) => (
        <circle key={`${x},${y}`} className="fm-computer-picture-corner" cx={x} cy={y} r="1.1" />
      ))}
      <circle className="fm-computer-picture-light" cx="29" cy="16.6" r="0.9" />
    </svg>
  );
}
