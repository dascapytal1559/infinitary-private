import * as m from "@shared/i18n/messages.generated";
import type { ProgramId } from "@shared/programUpdates";
import { useEffect } from "react";
import { programStepWords } from "../app/ProgramUpdatesNotice";
import { refreshProgramUpdates, updatePrograms, useHomeProgram } from "../app/programUpdatesState";
import { Button } from "../design";

/**
 * Update beside a refusal that says a program on the first mate's computer
 * is too old, such as a Claude account row's "Run "claude update"": it runs
 * that program's own updater there, and its step replaces the button while
 * it runs and once it is done. Nothing shows while that program has no
 * update to offer.
 */
export function ProgramUpdateButton({ program }: { program: ProgramId }) {
  const row = useHomeProgram(program);
  useEffect(() => {
    void refreshProgramUpdates();
  }, []);
  if (!row || (!row.offered && !row.step)) return null;
  const step = programStepWords(row);
  if (row.step && row.step !== "failed")
    return (
      <span className="fm-subs-credits" data-program-update-step={row.step}>
        {step}
      </span>
    );
  return (
    <>
      {step && (
        <span className="fm-subs-state" data-tone="danger" data-program-update-step="failed">
          {step}
        </span>
      )}
      {row.offered && (
        <Button
          variant="secondary"
          size="sm"
          data-program-update={program}
          onClick={() =>
            void updatePrograms({ computers: [{ deviceId: null, programs: [program] }] })
          }
        >
          {m.updateProgramsUpdate()}
        </Button>
      )}
    </>
  );
}
