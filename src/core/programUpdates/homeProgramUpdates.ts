import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import type { AccountVault } from "../pi/accountVault";
import { LocalPrograms } from "./localPrograms";
import { ProgramUpdates, type ProgramUpdatesHost } from "./programUpdates";

/**
 * The first mate's program updates, wired from the home's startup: its own
 * programs read and updated in process, every other computer through the
 * orders. A Claude Code update here reads each Claude account's health
 * again before it reads as done, since the vault keeps an older "too old"
 * for half a minute.
 */
export function homeProgramUpdates(
  host: Pick<ProgramUpdatesHost, "homeName" | "devices" | "work"> & {
    vault: Pick<AccountVault, "list" | "health">;
    /** One origin for every release source (`INFINITARY_PROGRAM_RELEASES_URL`). */
    releasesOrigin?: string;
  },
): ProgramUpdates {
  const { vault, releasesOrigin, ...rest } = host;
  return new ProgramUpdates({
    ...rest,
    local: new LocalPrograms(releasesOrigin ? { releasesOrigin } : {}),
    updatedHere: async (program) => {
      if (program !== "claude-code") return;
      await Promise.all(
        vault
          .list(CLAUDE_PROVIDER_ID)
          .map((account) => vault.health(account.id, { refresh: true })),
      );
    },
  });
}
