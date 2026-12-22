import * as m from "@shared/i18n/messages.generated";
import { offeredCount, programUpdatesRunning, updateList } from "@shared/programUpdates";
import { useEffect } from "react";
import { canUpdate, ProgramUpdatesTable } from "../app/ProgramUpdatesNotice";
import {
  everyOfferedUpdate,
  refreshProgramUpdates,
  updatePrograms,
  useProgramUpdates,
} from "../app/programUpdatesState";
import { Button } from "../design";
import { SettingRow } from "./settingRows";

/**
 * Settings → General's row for the programs the crew runs, under Version:
 * the same list and Update as the top bar's notice, and a line that says
 * so when every program is up to date.
 */
export function ProgramUpdatesRow() {
  const view = useProgramUpdates((state) => state.view);
  const problem = useProgramUpdates((state) => state.problem);
  useEffect(() => {
    void refreshProgramUpdates();
  }, []);
  if (!view) return null;
  const count = offeredCount(view);
  const computers = updateList(view);
  const installed = view.computers.some((computer) => computer.programs.length > 0);
  const request = everyOfferedUpdate(view);
  const running = programUpdatesRunning(view);
  return (
    <SettingRow
      id="program-updates"
      title={m.updateProgramsRowTitle()}
      description={
        count.programs > 0
          ? m.updateProgramsCount({ count: count.programs })
          : running
            ? m.updateProgramsUpdating()
            : installed
              ? m.updateProgramsRowCurrent()
              : m.updateProgramsRowNone()
      }
      detail={
        computers.length > 0 ? (
          <div style={{ marginTop: 8 }}>
            <ProgramUpdatesTable computers={computers} />
          </div>
        ) : undefined
      }
      error={problem}
      controlOnTitle={computers.length > 0}
      control={
        request || running ? (
          <Button
            size="sm"
            disabled={!request || !canUpdate(view)}
            pending={running && !canUpdate(view)}
            pendingLabel={m.updateProgramsUpdating()}
            onClick={() => {
              if (request) void updatePrograms(request);
            }}
          >
            {m.updateProgramsUpdate()}
          </Button>
        ) : null
      }
    />
  );
}
