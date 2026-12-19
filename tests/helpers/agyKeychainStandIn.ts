/**
 * agy's sign-in kept in a Mac's login keychain, played for the stand-in
 * programs (`agyStandIn.ts`, `agyCommandStandIn.ts`), never the real
 * keychain. The keychain item is a file the scenario names.
 *
 * It plays the save race agy #1959 and #2380 report and infinitary-labs
 * #1789 traces in agy's own logs: each run that finds the sign-in renews the
 * one-hour token, as the first run after it lapses does, and saves it back.
 * A save takes `saveMs`; a save that starts while another is under way fails
 * as `security add-generic-password -U` does with exit status 45. That run
 * then deletes the keychain item, once the other save has written it, and
 * writes the token into its own folder (`<gemini-dir>/antigravity-cli`),
 * replacing whatever stood at that name, as agy's composite token storage
 * does. A run with no keychain item finds a token in its own folder there.
 */

import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

export type AgyKeychain = {
  /** The file standing for the keychain item; present while the keychain holds the sign-in. */
  item: string;
  /** How long one save holds the keychain (default 1,000 ms). */
  saveMs?: number;
};

/** Where agy keeps a token in a folder of its own. */
function folderToken(geminiDir: string): string {
  return join(geminiDir, "antigravity-cli", "antigravity-oauth-token");
}

function signedIn(keychain: AgyKeychain, geminiDir: string): boolean {
  if (existsSync(keychain.item)) return true;
  try {
    return statSync(folderToken(geminiDir)).isFile();
  } catch {
    return false;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * One run's start: answers whether it found a sign-in and, when it did,
 * renews the token and saves it as agy does, losing the keychain item when
 * another save is under way.
 */
export async function agyStartsOnKeychain(
  keychain: AgyKeychain,
  geminiDir: string,
  log: (entry: Record<string, unknown>) => void,
): Promise<boolean> {
  if (!signedIn(keychain, geminiDir)) {
    log({ keychain: "no sign-in" });
    return false;
  }
  const saveMs = keychain.saveMs ?? 1_000;
  const saving = `${keychain.item}.saving`;
  let held: number;
  try {
    held = openSync(saving, "wx");
  } catch {
    log({ keychain: "save failed", exit: 45, folder: geminiDir });
    // agy deletes the item after the save it collided with has written it.
    await sleep(saveMs + 100);
    rmSync(keychain.item, { force: true });
    const token = folderToken(geminiDir);
    mkdirSync(join(token, ".."), { recursive: true });
    writeFileSync(`${token}.tmp`, "stand-in token", { mode: 0o600 });
    renameSync(`${token}.tmp`, token);
    return true;
  }
  await sleep(saveMs);
  writeFileSync(keychain.item, "stand-in token", { mode: 0o600 });
  closeSync(held);
  rmSync(saving, { force: true });
  log({ keychain: "saved" });
  return true;
}
