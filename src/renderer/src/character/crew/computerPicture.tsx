import { useEffect, useState } from "react";
import { pictureCache } from "../../app/pictureCache";

/**
 * A small computer, drawn as the stage draws its crew: a wireframe slab seen
 * from above, its corners marked, with a status light on its front. It
 * stands in the middle of each computer's own orbit so its crew circle
 * something (the captain's ask on INF-678, "draw a picture of the Mac Mini
 * and put it inside the Mac minis animation"). No device says what model it
 * is, so every computer without a picture of its own is this small desktop.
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

function ComputerBox() {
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

/**
 * A kept picture is a square, its clear edges included, so the picture itself
 * is cut out of it: a wide one then stands as close to its name as the box does.
 */
async function withoutClearEdges(url: string): Promise<string> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const { naturalWidth: width, naturalHeight: height } = image;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return url;
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, width, height);
  let [left, top, right, bottom] = [width, height, 0, 0];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (!data[(y * width + x) * 4 + 3]) continue;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
    }
  if (right <= left) return url;
  const cut = document.createElement("canvas");
  cut.width = right - left;
  cut.height = bottom - top;
  cut.getContext("2d")?.drawImage(image, -left, -top);
  return cut.toDataURL("image/png");
}

const pictureOf = pictureCache(
  (hash) => window.infinitary.devices.picture(hash),
  withoutClearEdges,
);

/**
 * What stands above a computer's name in the middle of its crew: the picture
 * chosen for it (docs/crew-orbits.md, "A computer's picture"), or the box
 * while it has none or its picture is not read yet.
 */
export function ComputerPicture({ hash }: { hash: string | undefined }) {
  const [read, setRead] = useState<{ hash: string; picture: string } | null>(null);
  useEffect(() => {
    if (!hash) return;
    let live = true;
    void pictureOf(hash).then((picture) => {
      if (live && picture) setRead({ hash, picture });
    });
    return () => {
      live = false;
    };
  }, [hash]);
  return hash && read?.hash === hash ? (
    <img className="fm-computer-picture" src={read.picture} alt="" draggable={false} />
  ) : (
    <ComputerBox />
  );
}
