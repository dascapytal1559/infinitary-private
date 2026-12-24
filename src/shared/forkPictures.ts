// The frames project compiles src/shared with no types, so the `import.meta.glob` types are Vite's here.
/// <reference types="vite/client" />
/**
 * The pictures of the fork's features in `fork/pictures/`, found by row id: a
 * feature's `<id>.png` shows it as it is now, and its `<id>-before.png`, where
 * one exists, shows the same view as upstream has it. Settings → Features
 * draws them on the open feature.
 */
const files = import.meta.glob("../../fork/pictures/*.png", {
  eager: true,
  query: "?url",
  import: "default",
}) as Record<string, string>;

export type ForkPictures = { before?: string; after?: string };

/** The id a picture's file name belongs to, and whether it is the before. */
export function pictureOf(path: string): { id: string; before: boolean } {
  const name = path.slice(path.lastIndexOf("/") + 1).replace(/\.png$/, "");
  return name.endsWith("-before")
    ? { id: name.slice(0, -"-before".length), before: true }
    : { id: name, before: false };
}

/** The pictures of each feature, by row id, from `files` (the bundled folder unless a test gives its own). */
export function forkPictures(found: Record<string, string> = files): Map<string, ForkPictures> {
  const byId = new Map<string, ForkPictures>();
  for (const [path, url] of Object.entries(found)) {
    const { id, before } = pictureOf(path);
    byId.set(id, { ...byId.get(id), [before ? "before" : "after"]: url });
  }
  return byId;
}
