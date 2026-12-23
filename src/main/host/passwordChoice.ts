import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PasswordChoice } from "../../core/secrets/approvals";
import { writePrivateFile } from "../../core/secrets/custody";

/**
 * Where a Mac keeps the person's answer to Never accept this Mac's password
 * (docs/secrets.md, the section of that name), read again on each confirmation so a
 * change counts at once. Absent until the person turns the switch; an
 * unreadable file reads as absent, so the Mac's hardware decides again.
 */
export type PasswordChoiceStore = {
  read(): PasswordChoice | undefined;
  save(choice: PasswordChoice): Promise<boolean>;
};

/**
 * One file in the flavor's own data folder, which stays with the computer: a
 * home move copies only its listed record (`RECORD_ROOTS`), and Reset
 * Infinitary removes it with the folder.
 */
export const PASSWORD_CHOICE_FILE = "password-choice.json";

export function passwordChoiceIn(dir: string): PasswordChoiceStore {
  const path = join(dir, PASSWORD_CHOICE_FILE);
  return {
    read: () => {
      try {
        const { choice } = JSON.parse(readFileSync(path, "utf8")) as { choice?: unknown };
        return choice === "never" || choice === "accept" ? choice : undefined;
      } catch {
        return undefined;
      }
    },
    save: async (choice) => {
      try {
        await writePrivateFile(path, `${JSON.stringify({ choice })}\n`);
        return true;
      } catch {
        return false;
      }
    },
  };
}
