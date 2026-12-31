import { join } from "node:path";
import {
  fullerFormAhead,
  isDamage,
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
 * neither form holds the other, or the compressed one is damaged, both are
 * listed: one conversation keeps nobody from their first mate, and no word of
 * it is let go. Any other failure throws, such as a failed read or too little
 * memory: another try may tell which form is whole, and nothing asks again once
 * the first mate has started.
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
    // i18n-exempt: a developer log line.
    let why = "each has words of its own";
    const words = await savedBytesAhead(packedPathOf(at)).catch((caught: unknown) => {
      if (!isDamage(caught)) throw caught;
      why = String(caught);
      return null;
    });
    const fuller = words && (await fullerFormAhead(at, words));
    if (fuller) left.delete(fuller === "plain" ? packed : plain);
    // i18n-exempt: a developer log line.
    else log(`took over with both forms of ${plain} as they are: ${why}`);
  }
  return [...left];
}
