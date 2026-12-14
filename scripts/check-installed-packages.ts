// pnpm leaves out an optional package whose download failed, and says
// nothing: the install exits 0 and reports fewer packages added than it
// resolved (pnpm 11's linking returns early for an optional package whose
// download threw). An optional package here is mostly a platform's native
// part, such as the Claude SDK's or esbuild's, so the install looks whole
// and the first program that loads that part fails: a batch's Linux
// journeys failed with "Cannot find module" for the Claude SDK's Linux
// package after npm's registry timed out on it.
//
// pnpm still links the left-out package from each package that needs it, so
// a dropped package leaves a link that leads nowhere, and nothing else does:
// a package skipped because it is built for another platform gets no link at
// all. This reads every package link the install made in the folder it runs
// in and fails, naming each package left out, when a link leads nowhere.
//
// pnpm can also leave a patched package without its patch, and says nothing
// either. It copies the package in as published and applies the patch after,
// but pnpm 11.1.2, installing into a folder already installed, applies
// patches only below the project's own packages that changed: when a patch
// changes on a package that only an unchanged package needs, it copies the
// package in under the new patch and never applies it (pnpm 11.24.0 applies
// it). playwright-core sits below the unchanged @playwright/test, so after its
// patch changed, Playwright read a deadline function the core lacked, and
// every journey passed in no time without running. This reads each patch
// pnpm-workspace.yaml names and fails, naming each copy of its package the
// project uses that does not hold it.
//
// It runs first in the project's own postinstall, which every install runs
// after linking; the Windows installer check installs without scripts and
// runs it by itself (docs/testing.md, "pnpm's own download").

import { existsSync, readdirSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** A package the install left out: its name, its folder in pnpm's store, which names its version, and the packages that need it. */
type Dropped = { name: string; stored: string; neededBy: string[] };

/** A copy of a patched package without its patch: its name and version, its folder in pnpm's store, and the patch as pnpm-workspace.yaml names it. */
type Unpatched = { name: string; version: string; stored: string; patch: string };

/** One hunk of a patch, as the patched file holds it: the line it starts on, counted from 1, and its context and added lines. */
type Hunk = { start: number; lines: string[] };

/** What a patch does to one file of its package: the file's path in the package, whether the patch deletes it, and its hunks. */
type FilePatch = { path: string; deleted: boolean; hunks: Hunk[] };

/** How far pnpm's patch applier looks from a hunk's line for the hunk, in either direction. */
const PATCH_FUZZ_LINES = 20;

function entries(folder: string): string[] {
  try {
    return readdirSync(folder);
  } catch {
    return [];
  }
}

function packageLinks(folder: string): [string, string][] {
  const found: [string, string][] = [];
  for (const name of entries(folder)) {
    // .bin, .pnpm and pnpm's own state files are not packages.
    if (name.startsWith(".")) continue;
    if (name.startsWith("@")) {
      for (const scoped of entries(join(folder, name))) {
        found.push([`${name}/${scoped}`, join(folder, name, scoped)]);
      }
    } else found.push([name, join(folder, name)]);
  }
  return found;
}

function droppedPackages(root: string): Dropped[] {
  const modules = join(root, "node_modules");
  const store = join(modules, ".pnpm");
  // The project's own packages, those pnpm lifts for every package to find,
  // and each stored package's own (its folder holds it beside its links).
  const places: [string, string][] = [
    ["the project", modules],
    ["every package", join(store, "node_modules")],
  ];
  for (const entry of entries(store)) {
    if (entry !== "node_modules") places.push([entry, join(store, entry, "node_modules")]);
  }
  const dropped = new Map<string, Dropped>();
  for (const [needer, folder] of places) {
    for (const [name, path] of packageLinks(folder)) {
      // A link that leads nowhere; a package's own folder always exists.
      if (existsSync(path)) continue;
      // Where it leads, under the store: the left-out package's own folder.
      const stored = relative(store, resolve(dirname(path), readlinkSync(path))).split(sep)[0] || name;
      const known = dropped.get(stored) ?? { name, stored, neededBy: [] };
      if (needer !== "every package") known.neededBy.push(needer);
      dropped.set(stored, known);
    }
  }
  return [...dropped.values()];
}

/**
 * The patches pnpm-workspace.yaml names under patchedDependencies, by the
 * package and version each patches. It reads the block form pnpm writes, one
 * `name@version: path` line each, and only that key's lines.
 */
function patchedDependencies(root: string): Map<string, string> {
  const patches = new Map<string, string>();
  let text: string;
  try {
    text = readFileSync(join(root, "pnpm-workspace.yaml"), "utf8");
  } catch {
    return patches;
  }
  let inside = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(#.*)?$/.test(line)) continue;
    if (/^\S/.test(line)) {
      inside = /^patchedDependencies:\s*(#.*)?$/.test(line);
      continue;
    }
    if (!inside) continue;
    const pair = /^\s+(['"]?)(.+?)\1\s*:\s+(['"]?)(.+?)\3\s*(#.*)?$/.exec(line);
    if (pair?.[2] && pair[4]) patches.set(pair[2], pair[4]);
  }
  return patches;
}

/**
 * Every package folder the project uses: the folders its own links and the
 * links pnpm lifts for every package lead to, and every folder their
 * packages' links lead to in turn. A folder an earlier install left in the
 * store, such as a copy under a patch since changed, which pnpm keeps for
 * days, is linked from nothing the project uses.
 */
function usedPackages(modules: string, store: string): Set<string> {
  const used = new Set<string>();
  const read = new Set<string>();
  const folders = [modules, join(store, "node_modules")];
  for (let folder = folders.pop(); folder !== undefined; folder = folders.pop()) {
    if (read.has(folder)) continue;
    read.add(folder);
    for (const [name, path] of packageLinks(folder)) {
      let own: string;
      try {
        own = realpathSync(path);
      } catch {
        // A link that leads nowhere: a package left out, named above.
        continue;
      }
      if (used.has(own)) continue;
      used.add(own);
      // pnpm keeps a stored package's own links beside it, in the
      // node_modules folder that holds it, a scoped package one folder
      // further in; a workspace package keeps them in its own node_modules.
      if (!own.startsWith(store + sep)) folders.push(join(own, "node_modules"));
      else folders.push(name.startsWith("@") ? dirname(dirname(own)) : dirname(own));
    }
  }
  return used;
}

/** The files a patch in git's diff format changes, as pnpm's patch applier reads it. */
function readPatch(text: string): FilePatch[] {
  const files: FilePatch[] = [];
  const lines = text.split(/\r?\n/);
  let from = "";
  let file: FilePatch | undefined;
  for (let at = 0; at < lines.length; ) {
    const line = lines[at] ?? "";
    if (line.startsWith("--- ")) {
      from = line.slice(4).trimEnd();
      at++;
      continue;
    }
    if (line.startsWith("+++ ")) {
      // git ends a path with a tab when it holds a space, and some writers
      // leave one anyway.
      const to = line.slice(4).trimEnd();
      const deleted = to === "/dev/null";
      file = { path: (deleted ? from : to).replace(/^[ab]\//, ""), deleted, hunks: [] };
      files.push(file);
      at++;
      continue;
    }
    const header = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (!header || !file) {
      at++;
      continue;
    }
    let oldLeft = Number(header[1] ?? 1);
    let newLeft = Number(header[3] ?? 1);
    const hunk: Hunk = { start: Number(header[2]), lines: [] };
    at++;
    while ((oldLeft > 0 || newLeft > 0) && at < lines.length) {
      const body = lines[at] ?? "";
      at++;
      if (body.startsWith("\\")) continue;
      if (body.startsWith("-")) {
        oldLeft--;
        continue;
      }
      // An added line, or a context line, whose leading space some editors
      // strip from an empty line.
      hunk.lines.push(body.slice(1));
      if (!body.startsWith("+")) oldLeft--;
      newLeft--;
    }
    file.hunks.push(hunk);
  }
  return files;
}

/**
 * Whether a package folder holds a patch, as pnpm itself tells a patch
 * already applied: each hunk's context and added lines stand in the file,
 * trailing spaces aside, within pnpm's fuzz of the hunk's own line, tried
 * nearest first as pnpm tries them; a deleted file is gone.
 */
function holdsPatch(folder: string, patch: FilePatch[]): boolean {
  return patch.every((file) => {
    const path = join(folder, file.path);
    if (file.deleted) return !existsSync(path);
    let fileLines: string[];
    try {
      fileLines = readFileSync(path, "utf8").split("\n");
    } catch {
      return false;
    }
    return file.hunks.every((hunk) => {
      for (let fuzz = 0; Math.abs(fuzz) <= PATCH_FUZZ_LINES; fuzz = fuzz < 0 ? -fuzz : -fuzz - 1) {
        const first = hunk.start - 1 + fuzz;
        if (first < 0 || first + hunk.lines.length > fileLines.length) continue;
        if (hunk.lines.every((line, k) => (fileLines[first + k] ?? "").trimEnd() === line.trimEnd())) return true;
      }
      return false;
    });
  });
}

function unpatchedPackages(root: string): Unpatched[] {
  const patches = patchedDependencies(root);
  if (patches.size === 0) return [];
  const modules = join(root, "node_modules");
  let store: string;
  try {
    // Links resolve to real paths, so the store is read by its real path too.
    store = realpathSync(join(modules, ".pnpm"));
  } catch {
    return [];
  }
  const installed: { folder: string; name: string; version: string }[] = [];
  for (const folder of usedPackages(modules, store)) {
    try {
      const { name, version } = JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as {
        name?: string;
        version?: string;
      };
      if (name && version) installed.push({ folder, name, version });
    } catch {
      // Not a package: nothing to patch.
    }
  }
  const unpatched: Unpatched[] = [];
  for (const [key, patchPath] of patches) {
    // A scoped package's name starts with @, so its version follows the last @.
    const versionAt = key.lastIndexOf("@");
    const name = versionAt > 0 ? key.slice(0, versionAt) : key;
    const wanted = versionAt > 0 ? key.slice(versionAt + 1) : undefined;
    const patch = readPatch(readFileSync(resolve(root, patchPath), "utf8"));
    for (const copy of installed) {
      if (copy.name !== name || (wanted !== undefined && copy.version !== wanted)) continue;
      if (holdsPatch(copy.folder, patch)) continue;
      const stored = relative(store, copy.folder).split(sep)[0] || copy.folder;
      unpatched.push({ name, version: copy.version, stored, patch: patchPath });
    }
  }
  return unpatched;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = process.cwd();
  const dropped = droppedPackages(root);
  if (dropped.length > 0) {
    console.error(
      `pnpm left out ${dropped.length} package(s) it could not download, without saying so: it skips an optional package whose download failed.`,
    );
    for (const item of dropped) {
      const needed = item.neededBy.length > 0 ? `, needed by ${item.neededBy.join(", ")}` : "";
      console.error(`  ${item.name} (${item.stored})${needed}`);
    }
    console.error("Run the install again: pnpm's warnings above name each download it tried again.");
  }
  const unpatched = unpatchedPackages(root);
  if (unpatched.length > 0) {
    console.error(
      `pnpm left ${unpatched.length} patched package(s) without its patch, without saying so: installing into a folder already installed, it applies a changed patch only below the project's own packages that changed.`,
    );
    for (const item of unpatched) {
      console.error(`  ${item.name}@${item.version} (${item.stored}) without ${item.patch}`);
    }
    console.error(
      "Run pnpm install --force: it copies every package in again and applies every patch. Removing only the copy and installing again leaves it unpatched.",
    );
  }
  if (dropped.length > 0 || unpatched.length > 0) process.exit(1);
}
