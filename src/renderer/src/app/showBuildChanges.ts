import type { BuildChangesAsk } from "@shared/buildChanges";
import * as m from "@shared/i18n/messages.generated";
import { useShellStore } from "./store";
import { setUpdateNoticeOpen, useUpdateState } from "./updateState";

/**
 * "+N" pressed (FORK.md, "Updating itself"): asks for the card listing that
 * stretch's changes, then leaves the update panel for Home, where the core's
 * event puts the card in front. The panel stays until the answer, so a press
 * nothing could answer says so where it was pressed.
 */
export async function showBuildChanges(
  ask: BuildChangesAsk,
  say: (problem: string | null) => void = (problem) => useUpdateState.setState({ problem }),
): Promise<void> {
  say(null);
  try {
    await window.infinitary.update.showChanges(ask);
  } catch {
    say(m.updateForkChangesFailed());
    return;
  }
  setUpdateNoticeOpen(false);
  const shell = useShellStore.getState();
  if (shell.view !== "home") shell.setView("home");
}
