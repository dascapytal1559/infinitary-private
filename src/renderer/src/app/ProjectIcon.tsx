import { projectInitial } from "@shared/projectIcon";
import { useEffect, useState } from "react";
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

/**
 * A project's icon (docs/crew-orbits.md, "Project suns"), or its key (else its
 * initial) on a quiet tile while it has none or its picture is not read yet.
 * The tile widens past `size` to hold a key of up to four letters at the
 * initial's size. Decorative: the holder names the project.
 */
export function ProjectIcon({
  name,
  projectKey,
  hash,
  size,
}: {
  name: string;
  projectKey?: string;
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
    <span
      className="fm-project-icon fm-project-icon-initial"
      aria-hidden="true"
      style={{
        minWidth: size,
        height: size,
        paddingInline: Math.round(size * 0.2),
        borderRadius,
        fontSize: Math.round(size * 0.47),
      }}
    >
      {projectKey ?? projectInitial(name)}
    </span>
  );
}
