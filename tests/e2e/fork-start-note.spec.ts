import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { openDatabase } from "../../src/core/storage/db";
import { SAVED_DATA_REFUSAL_TITLE } from "../../src/core/storage/savedDataCompatibility";
import { RUN_WORDS } from "../../src/main/runCommand";
import { recordNewerMigration } from "../helpers/database";
import { scratchDir } from "../helpers/scratchDirs";
import { endCommands, run, runEnv, waitForRunListener } from "./commandRun";
import { forkCheckout } from "./forkCheckout";
import { launchApp } from "./launch";

/**
 * A build of the fork tells `fork/go-live.sh` that it runs by writing
 * `running.json` in its builds folder; without it the script puts the old app
 * and the saved record back (FORK.md, "Updating itself"). INF-1268 found the
 * note written before the record was opened, so a build that then failed
 * stayed installed; its approved repair writes the note only once the program
 * has started. Data: the built app on a throwaway data folder and home, as a
 * stood-in build of a throwaway checkout. The window that controls another
 * computer is in app-follows-home.spec.ts, which has one.
 */

test.afterEach(endCommands);

/** A data folder, the note beside it, and what a run of the stood-in build starts with. */
async function forkBuild() {
  // Inside a scratch folder, so the builds folder beside the data goes with it.
  const userDataDir = join(scratchDir("infinitary-fork-start-note-"), "data");
  mkdirSync(userDataDir);
  const { resources, installed } = forkCheckout("0.0.1", "0.0.2");
  const fork = { INFINITARY_UPDATE_FORK_RESOURCES: resources };
  return {
    userDataDir,
    installed,
    fork,
    note: join(`${userDataDir}.fork-builds`, "running.json"),
    env: await runEnv(userDataDir, fork),
  };
}

/** Holds a run once it accepted its saved record, before its start is done. */
function startedHold() {
  const hold = join(scratchDir("infinitary-fork-start-note-hold-"), "hold");
  // e2e-fixture: input -- holds the run's start back until the journey lets it go
  writeFileSync(hold, "");
  return {
    env: { INFINITARY_RUN_STARTED_HOLD: hold },
    reached: () => expect.poll(() => existsSync(`${hold}.reached`), { timeout: 30_000 }).toBe(true),
    stopping: () => expect.poll(() => existsSync(`${hold}.stopping`)).toBe(true),
    letGo: () => rmSync(hold),
  };
}

test("a build of the fork that refuses the saved record never says it started", async () => {
  const f = await forkBuild();
  const db = openDatabase(f.userDataDir);
  recordNewerMigration(db);
  db.close();

  const ran = run(f.env);

  await ran.exited;
  expect(ran.error()).toContain(SAVED_DATA_REFUSAL_TITLE);
  expect(existsSync(f.note)).toBe(false);
});

test("a build of the fork says it started once its first mate has, and a window beside it says nothing", async () => {
  // A command and a window beside it, each a launch of the built app.
  test.setTimeout(120_000);
  const f = await forkBuild();
  const hold = startedHold();
  const ran = run({ ...f.env, ...hold.env });
  await hold.reached();
  expect(existsSync(f.note)).toBe(false);

  hold.letGo();
  await ran.started();
  await waitForRunListener(f.userDataDir);
  await expect.poll(() => existsSync(f.note)).toBe(true);
  expect(JSON.parse(readFileSync(f.note, "utf8"))).toEqual({ commit: f.installed });

  rmSync(f.note);
  const beside = await launchApp({ userDataDir: f.userDataDir, env: f.fork });
  try {
    // Answered only once the window's own start is done, past where the note is written.
    expect(await beside.page.evaluate(() => window.infinitary.devices.thisMac())).toMatchObject({
      byCommand: true,
    });
    expect(existsSync(f.note)).toBe(false);
  } finally {
    await beside.close();
  }
});

test("a build of the fork stopped while it starts never says it started", async () => {
  const f = await forkBuild();
  const hold = startedHold();
  const ran = run({ ...f.env, ...hold.env });
  await hold.reached();

  ran.child.kill("SIGTERM");
  await hold.stopping();
  hold.letGo();

  expect(await ran.exited, ran.error()).toBe(0);
  expect(ran.lines()).toEqual([RUN_WORDS.stopped]);
  expect(existsSync(f.note)).toBe(false);
});
