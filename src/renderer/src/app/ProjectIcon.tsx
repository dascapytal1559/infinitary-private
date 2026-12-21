import { projectInitial } from "@shared/projectIcon";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import "./ProjectIcon.css";

// A hash names one picture for good, so each is read once per window.
const pictures = new Map<string, Promise<string | null>>();

function pictureOf(hash: string): Promise<string | null> {
  const known = pictures.get(hash);
  if (known) return known;
  const read = window.infinitary.projects.icon(hash).then(
    (icon) => (icon ? `data:image/png;base64,${icon.png}` : null),
    () => null,
  );
  pictures.set(hash, read);
  // A read that found nothing (an older home, a lost connection) is asked again.
  void read.then((picture) => {
    if (picture === null) pictures.delete(hash);
  });
  return read;
}

/** A tile's letters at 30 px, by how many there are, and the air they keep inside its border each side. */
const TILE = { px: 30, borderPx: 1, clearPx: 4, letterPx: [14, 14, 11, 8.5] } as const;

/**
 * A project's or a project group's icon (docs/crew-orbits.md, "Project suns"),
 * or its `letters` (else the name's initial) on a quiet tile while it has none
 * or its picture is not read yet. The tile is the picture's own square, and
 * its letters shrink with their count to fit it. Decorative: the holder names
 * what it stands for.
 */
export function ProjectIcon({
  name,
  letters,
  hash,
  size,
}: {
  name: string;
  letters?: string;
  hash: string | undefined;
  size: number;
}) {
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
  const borderRadius = Math.round(size * 0.23);
  return hash && read?.hash === hash ? (
    <img
      className="fm-project-icon"
      src={read.picture}
      alt=""
      style={{ width: size, height: size, borderRadius }}
      draggable={false}
    />
  ) : (
    <LetterTile letters={letters ?? projectInitial(name)} size={size} borderRadius={borderRadius} />
  );
}

function LetterTile({
  letters,
  size,
  borderRadius,
}: {
  letters: string;
  size: number;
  borderRadius: number;
}) {
  const words = useRef<HTMLSpanElement>(null);
  const scale = size / TILE.px;
  const count = Math.min(Array.from(letters).length, TILE.letterPx.length);
  // biome-ignore lint/correctness/useExhaustiveDependencies: new letters are measured again
  useLayoutEffect(() => {
    const word = words.current;
    const tile = word?.parentElement;
    if (!word || !tile) return;
    const fit = () => {
      word.style.fontSize = "";
      // Shares of the tile, since the crew scene draws it under a scale of its own.
      const share = word.getBoundingClientRect().width / tile.getBoundingClientRect().width;
      const room = 1 - (2 * (TILE.borderPx + TILE.clearPx * scale)) / size;
      if (share > room) word.style.fontSize = `${room / share}em`;
    };
    fit();
    // The first letters a window draws may stand in another face until its own is read.
    void document.fonts.ready.then(fit);
  }, [letters, size, scale]);
  return (
    <span
      className="fm-project-icon fm-project-icon-letters"
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        borderRadius,
        fontSize: (TILE.letterPx[count - 1] ?? TILE.letterPx[0]) * scale,
        letterSpacing: count === TILE.letterPx.length ? "-0.06em" : undefined,
      }}
    >
      <span ref={words}>{letters}</span>
    </span>
  );
}
