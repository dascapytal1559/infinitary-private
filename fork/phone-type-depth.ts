/**
 * Reads how deeply each type the iPhone app builds at run time nests, from an archive's dSYMs, and fails past a limit.
 *
 * Swift builds a generic type's metadata from its mangled name the first time the type is used, decoding the name
 * recursively, about 1.3 KB of stack per level. SwiftUI views nest one generic level per modifier and stack, so a view
 * that inlines its parts makes one very deep type. A build of the fork's phone closed at launch on a stack overflow in
 * that decoder: the first card's face, 66 levels deep, was first used deep inside the iPhone column's layout pass, where
 * the 1 MB main-thread stack ran out. A simulator's main thread has 8 MB, but the app the phone tests run is linked with
 * a phone's stack, so those tests show it.
 *
 * Each such use reads a "demangling cache variable for type metadata" symbol, named `$s...Md` after the type's mangled
 * name, so the dSYM lists every type the app decodes this way. Its depth is the most `Type` nodes on one path of
 * `swift-demangle -tree-only`'s tree.
 *
 *   node fork/phone-type-depth.ts <Infinitary.xcarchive> [--limit <levels>]
 */
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

/**
 * The deepest the app's types may nest: about 52 KB of stack for one type's first decoding, where the card face that
 * closed the phone at launch took 66 levels. A view past it puts a large part behind `AnyView` with `eraseToAnyView()`
 * (PhoneShallowTypes.swift).
 */
export const PHONE_TYPE_DEPTH_LIMIT = 40;

export type TypeDepth = { symbol: string; depth: number };

/** Each symbol's depth from `swift-demangle -tree-only` text, which heads each symbol's tree with "Demangling for". */
export async function typeDepths(lines: AsyncIterable<string> | Iterable<string>): Promise<TypeDepth[]> {
  const depths: TypeDepth[] = [];
  let current: TypeDepth | undefined;
  // One entry per open node: its indent and whether it is a Type.
  const open: { indent: number; type: boolean }[] = [];
  let types = 0;
  for await (const line of lines) {
    if (line.startsWith("Demangling for ")) {
      current = { symbol: line.slice("Demangling for ".length).trim(), depth: 0 };
      depths.push(current);
      open.length = 0;
      types = 0;
      continue;
    }
    const node = /^( *)kind=(\w+)/.exec(line);
    if (!node || !current) continue;
    const indent = node[1]!.length;
    while (open.length > 0 && open.at(-1)!.indent >= indent) {
      if (open.pop()!.type) types--;
    }
    const type = node[2] === "Type";
    open.push({ indent, type });
    if (type) types++;
    if (types > current.depth) current.depth = types;
  }
  return depths;
}

/** The binaries of every dSYM in an archive: the app's and each extension's. */
export function archiveDwarfFiles(archive: string): string[] {
  const dsyms = join(archive, "dSYMs");
  if (!existsSync(dsyms)) throw new Error(`${archive} holds no dSYMs folder`);
  const files = readdirSync(dsyms)
    .filter((name) => name.endsWith(".dSYM"))
    .flatMap((name) => {
      const dwarf = join(dsyms, name, "Contents/Resources/DWARF");
      return existsSync(dwarf) ? readdirSync(dwarf).map((file) => join(dwarf, file)) : [];
    });
  if (files.length === 0) throw new Error(`${dsyms} holds no dSYM binaries`);
  return files;
}

/** The type metadata demangling cache variables a binary's symbol table names, each once. */
export function typeMetadataCaches(dwarf: string): string[] {
  const names = execFileSync("nm", ["-j", dwarf], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 }).split("\n");
  return [...new Set(names.map((name) => name.trim()).filter((name) => /^_?\$s\S*Md$/.test(name)))];
}

/**
 * Every listed symbol's depth, through one `swift-demangle -tree-only`, whose output is read as it comes; each symbol
 * comes back ending `MD`. Throws when the demangler cannot read one.
 */
export async function demangledDepths(symbols: string[]): Promise<TypeDepth[]> {
  if (symbols.length === 0) return [];
  const child = spawn("xcrun", ["swift-demangle", "-tree-only"], { stdio: ["pipe", "pipe", "inherit"] });
  const ended = new Promise<void>((done, fail) => {
    child.on("error", fail);
    child.on("close", (code) => (code === 0 ? done() : fail(new Error(`swift-demangle ended with ${code}`))));
  });
  // Swift 6.4 ends a cache variable's name `Md`, which an older demangler cannot read whatever its type; every Swift
  // reads the older `MD`, and the ending says nothing of the type.
  child.stdin.end(`${symbols.map((symbol) => symbol.replace(/Md$/, "MD")).join("\n")}\n`);
  const depths = await typeDepths(createInterface({ input: child.stdout, crlfDelay: Number.POSITIVE_INFINITY }));
  await ended;
  // The demangler prints <<NULL>> for a name it cannot read and still ends well, so such a type has no level at all.
  const unread = depths.filter(({ depth }) => depth === 0);
  if (unread.length > 0 || depths.length !== symbols.length) {
    throw new Error(
      `swift-demangle read ${depths.length - unread.length} of ${symbols.length} run-time types, so how deeply the rest`
        + ` nest is unknown${unread[0] ? `; the first it could not read is ${unread[0].symbol.slice(0, 160)}` : ""}.\n`
        + `Select the Xcode that built the archive, or a newer one, with DEVELOPER_DIR or xcode-select, and check again.`,
    );
  }
  return depths;
}

/** A demangled type in one readable line, shortened in its middle. */
function readable(symbols: string[]): string[] {
  const text = execFileSync("xcrun", ["swift-demangle", "--simplified"], {
    input: symbols.join("\n"),
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return text
    .split("\n")
    .slice(0, symbols.length)
    .map((line) => line.replace(/^demangling cache variable for type metadata for /, ""))
    .map((line) => (line.length > 240 ? `${line.slice(0, 160)} … ${line.slice(-70)}` : line));
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { limit: { type: "string" } },
  });
  const archive = positionals[0];
  if (!archive) throw new Error("usage: node fork/phone-type-depth.ts <Infinitary.xcarchive> [--limit <levels>]");
  const limit = values.limit === undefined ? PHONE_TYPE_DEPTH_LIMIT : Number(values.limit);
  if (!Number.isInteger(limit) || limit < 1) throw new Error(`--limit must be a whole number of levels, not ${values.limit}`);

  const depths = (await Promise.all(archiveDwarfFiles(archive).map((dwarf) => demangledDepths(typeMetadataCaches(dwarf)))))
    .flat()
    .sort((a, b) => b.depth - a.depth);
  if (depths.length === 0) throw new Error(`${archive}'s dSYMs name no type metadata demangling cache variable`);
  const deepest = depths[0]!;
  const over = depths.filter(({ depth }) => depth > limit);
  if (over.length === 0) {
    console.log(`${depths.length} types decoded at run time; the deepest nests ${deepest.depth} levels, within ${limit}`);
    return;
  }
  const shown = over.slice(0, 10);
  const names = readable(shown.map(({ symbol }) => symbol));
  console.error(
    `${over.length} of the app's ${depths.length} run-time types nest deeper than ${limit} levels:\n`
      + shown.map(({ depth }, index) => `  ${depth} levels: ${names[index]}`).join("\n")
      + (over.length > shown.length ? `\n  and ${over.length - shown.length} more` : "")
      + `\nA type this deep can use up the phone's 1 MB main-thread stack as Swift first decodes it. Put a large part of`
      + ` the view behind AnyView with eraseToAnyView(), or break its long modifier chain with it, or move the part into`
      + ` a View of its own, until every type nests at most ${limit} levels.`,
  );
  process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
