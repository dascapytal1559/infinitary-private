import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import type { RequiredAction } from "../../src/shared/requiredActions";
import { scratchDir } from "../helpers/scratchDirs";
import { standInSudo } from "../helpers/standInSudo";
import { launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { expandDock, nowRow, openGroup, pressRow } from "./rails";
import { shownCard } from "./stack";
import { MAC_ONLY_TAG } from "./tags";
import { focusOn, pressKey, typeInto } from "./windowKeys";

/**
 * A password typed on a step's card runs its command as administrator
 * (INF-197's approved plan; docs/required-actions.md, "Run with password"):
 * the card in a Mac window draws a masked field, a wrong password asks again
 * there, the right one completes the step, and the password is in no file the
 * app keeps. A stand-in plays sudo.
 */

const TITLE = "Finish setting up Xcode";
const PASSWORD = "Tr0ub4dor&3 $HOME 'staple'";

function seed(userDataDir: string): { key: string; id: string } {
  // The finished crewmate's working copy. A row with neither one nor a
  // conversation reads as a start a quit cut off, which the app starts again:
  // with no signed-in model that start fails and wakes the first mate, whose
  // sign-in card then takes the stage while the step's card is down for its run.
  const worktreeDir = join(userDataDir, "worktrees", "ios-source");
  mkdirSync(worktreeDir, { recursive: true });
  const db = openDatabase(userDataDir);
  try {
    const tasks = new TaskService({ db, strict: true });
    const source = seedTask(tasks, {
      id: "ios-source",
      title: "Build the phone app",
      status: "completed",
      worktreeDir,
    });
    const action: RequiredAction = {
      id: "first-launch",
      target: "this Mac",
      title: TITLE,
      consequence: "Until then nothing builds there.",
      whyOnlyYou: "It needs your administrator password",
      instructions: ["Run the command."],
      criterion: "The command exits with status 0.",
      prerequisites: [],
      completion: { kind: "terminal" },
      terminal: { command: "printf 'set up\\n'", on: ["this-mac"], administrator: true },
    };
    tasks.delivery.declareRequiredActions(
      source.id,
      { cardId: "card-ios-1", offerId: "offer-1", actions: [action] },
      true,
    );
    const row = tasks.listOpen().find((record) => record.delivery?.captainAction);
    if (!row) throw new Error("The step filed no row");
    tasks.delivery.presentCaptainAction(row.id);
    tasks.delivery.deferCaptainAction(row.id);
    return { key: row.key, id: row.id };
  } finally {
    db.close();
  }
}

/** The files under `root` whose bytes hold the password. */
function holding(root: string): string[] {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => readFileSync(path).includes(PASSWORD));
}

test("a password typed on the step's card runs it, after a wrong one asks again", {
  tag: MAC_ONLY_TAG,
}, async () => {
  test.skip(process.platform !== "darwin", "Only a Mac window draws the password field");
  const userDataDir = scratchDir("infinitary-administrator-step-");
  const row = seed(userDataDir);
  const sudo = standInSudo("asks", PASSWORD);
  const launched = await launchApp({ userDataDir, env: { INFINITARY_STEP_SUDO: sudo.program } });
  const { app, page } = launched;
  const output: string[] = [];
  app.process().stdout?.on("data", (chunk) => output.push(String(chunk)));
  app.process().stderr?.on("data", (chunk) => output.push(String(chunk)));
  page.on("console", (message) => output.push(message.text()));
  try {
    await resizeWindow(app, page, { width: 1280, height: 900 });
    await expandDock(page, "now");
    await openGroup(page, "backlog");
    await expect(nowRow(page, row.key)).toBeVisible();
    await pressRow(page, row.key);
    const card = shownCard(page, TITLE);
    const field = card.getByLabel(/^Your password on /);
    const thread = () =>
      page.evaluate(
        async (id) => (await window.infinitary.cards.thread(id)).messages.map((line) => line.text),
        `card-fm-required-action-${row.id}`,
      );
    await expect(field).toHaveAttribute("type", "password");
    // No reply field under the masked one, where a mistaken paste would post to the thread.
    await expect(page.getByPlaceholder("anything to add?")).toHaveCount(0);

    await focusOn(field);
    await typeInto(field, "letmein");
    await pressKey(field, "Enter");
    await expect
      .poll(thread)
      .toEqual(
        expect.arrayContaining([
          expect.stringMatching(/did not accept the password, so nothing ran\. Type it again\.$/),
        ]),
      );
    await expect(field).toHaveValue("");

    // Tab alone reaches the field again from the control before it, and Enter runs it.
    await focusOn(field);
    await page.keyboard.press("Shift+Tab");
    await expect(field).not.toBeFocused();
    await page.keyboard.press("Tab");
    await expect(field).toBeFocused();
    await typeInto(field, PASSWORD);
    await pressKey(field, "Enter");
    await expect
      .poll(thread)
      .toEqual(
        expect.arrayContaining([
          expect.stringMatching(
            /^It ran as administrator on .+ and exited with status 0\.\n\nset up$/,
          ),
        ]),
      );
    await expect
      .poll(
        async () =>
          (await page.evaluate(() => window.infinitary.tasks.board())).tasks.find(
            (task) => task.key === row.key,
          )?.status,
      )
      .toBe("done");
    expect((await thread()).join("\n")).not.toContain(PASSWORD);
  } finally {
    await launched.close();
  }
  // Read after the close, when everything the app keeps is on disk.
  expect(holding(userDataDir)).toEqual([]);
  expect(holding(sudo.root)).toEqual([]);
  expect(output.join("")).not.toContain(PASSWORD);
});
