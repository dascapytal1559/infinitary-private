import { createHash } from "node:crypto";
import { lstat, readFile, realpath } from "node:fs/promises";
import { PROJECT_ICON_MAX_BYTES, projectIconTypeOf } from "@shared/projectIcon";
import type { MediaProbe } from "../pi/cardImages";

/**
 * A chosen picture as a project's icon or a computer's picture keeps it
 * (docs/crew-orbits.md, "Project suns" and "A computer's picture"): a file
 * read at most 5 MB long, drawn to a square PNG and named by its content hash.
 */

/** The first of `paths` that is a file, or null when none is or it is too large. */
export async function pictureFile(paths: readonly string[]): Promise<Buffer | null> {
  for (const each of paths) {
    const file = await realpath(each).catch(() => null);
    if (!file) continue;
    const stat = await lstat(file);
    if (!stat.isFile()) continue;
    if (stat.size > PROJECT_ICON_MAX_BYTES) break;
    return readFile(file);
  }
  return null;
}

/** The size a chosen picture may have, as a refusal says it. */
export function largestPicture(): string {
  return `${PROJECT_ICON_MAX_BYTES / 1024 / 1024} MB`;
}

/** `word` is what a refusal calls it. */
export async function drawIconPicture(
  bytes: Buffer,
  probe: MediaProbe | undefined,
  word: "icon" | "picture",
): Promise<{ hash: string; png: Buffer }> {
  const contentType = bytes.length <= PROJECT_ICON_MAX_BYTES ? projectIconTypeOf(bytes) : null;
  if (!contentType)
    throw new Error(
      `${word === "icon" ? "An" : "A"} ${word} is a PNG, JPEG, WebP or SVG picture of at most ${largestPicture()}.`,
    );
  if (!probe) throw new Error("This computer cannot read pictures.");
  const drawn = await probe({ bytes, contentType });
  if (!drawn.ok || !drawn.png)
    throw new Error(
      `The ${word} was not set: ${drawn.ok ? "no picture was drawn" : drawn.reason}.`,
    );
  return { hash: createHash("sha256").update(drawn.png).digest("hex"), png: drawn.png };
}
