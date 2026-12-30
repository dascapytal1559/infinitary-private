import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { fakeCrewmate, fakeCrewTimersEachTest, setup } from "../../../tests/helpers/crewHarness";
import { packSession } from "../../../tests/helpers/packedSession";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { crewmateSessionsDir } from "../paths";
import { LOCAL_MACHINE_ID } from "../session/session";

fakeCrewTimersEachTest();

// Review of INF-1547: a task's record names its conversation's file, and only the task's own folder is written in.
it("writes back no compressed conversation outside the task's own folder, though its record names one", () => {
  const { supervisor, paths } = setup(fakeCrewmate());
  const own = crewmateSessionsDir(paths, "forecast");
  const elsewhere = scratchDir("another-records-sessions-");
  mkdirSync(own, { recursive: true });
  const name = "2026-09-10T08-00-00-000Z_pi.jsonl";
  const saved = (dir: string) =>
    supervisor.sessions.savedConversation("forecast", LOCAL_MACHINE_ID, join(dir, name));
  for (const dir of [elsewhere, own]) {
    writeFileSync(join(dir, name), '{"type":"session","version":3,"id":"pi","cwd":"/work"}\n');
    // Plain, it opens wherever it is.
    expect(saved(dir)).toBe(join(dir, name));
    packSession(join(dir, name));
  }

  expect(saved(elsewhere)).toBeUndefined();
  expect(readdirSync(elsewhere)).toEqual([`${name}.zst`]);
  expect(saved(own)).toBe(join(own, name));
});
