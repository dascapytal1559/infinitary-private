import { join } from "node:path";
import {
  fullerFormAhead,
  isRecordPacked,
  packedPathOf,
  plainNameOf,
  savedBytesAhead,
} from "../storage/packedSessions";

/**
 * The `paths` laid out in `files` that the first mate starts from: of each
 * conversation, the one form that holds all of it. A copy gets a compressed
 * conversation before its older plain one goes, and the home may be lost
 * between the two; readers take the plain one, and a reopened task would go on
 * in it without the later words. The other form is only left off the list,
 * since the arrival places what is listed and clears the rest away. Where
 * neither form holds the other, or one cannot be read, both are listed: one
 * conversation keeps nobody from their first mate, and no word of it is let go.
 */
export async function takeOverForms(
  files: string,
  paths: readonly string[],
  log: (line: string) => void,
): Promise<string[]> {
  const left = new Set(paths);
  for (const packed of paths) {
    const plain = plainNameOf(packed);
    if (!isRecordPacked(packed) || !left.has(plain)) continue;
    const at = join(files, ...plain.split("/"));
    try {
      const fuller = await fullerFormAhead(at, await savedBytesAhead(packedPathOf(at)));
      if (!fuller) {
        // i18n-exempt: a developer log line.
        log(`took over with both forms of ${plain} as they are: each has words of its own`);
        continue;
      }
      left.delete(fuller === "plain" ? packed : plain);
    } catch (caught) {
      // i18n-exempt: a developer log line.
      log(`took over with both forms of ${plain} as they are: ${String(caught)}`);
    }
  }
  return [...left];
}
