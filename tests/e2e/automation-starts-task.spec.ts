import { execFile, execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { fencedSpans } from "@shared/outsideData";
import { decode } from "@toon-format/toon";
import { INBOX_EVENT, INBOX_FENCE, INBOX_ID } from "../../src/core/integrations";
import { openDatabase } from "../../src/core/storage/db";
import * as m from "../../src/shared/i18n/messages.generated";
import { scratchDir } from "../helpers/scratchDirs";
import { type LaunchedApp, launchApp, SHORT_TICK } from "./launch";
import { FM_SEAT_HOLD_MARKER, startMockProvider } from "./mockProvider";
import { seedProject } from "./projectSeed";
import { promptInput } from "./prompt";
import { readSavedData } from "./savedData";
import {
  ALERT_RULE,
  ALERT_WORDS,
  notStartedWords,
  type RuleStartsSeen,
  ruleStartsTask,
} from "./scenarios/ruleStartsTask";
import { settingsSection } from "./settings";
import {
  focusOn,
  pressKey,
  runFromSearch,
  typeInto,
  typeToOption,
  untilFocused,
} from "./windowKeys";

/**
 * A rule that starts a task by itself (docs/automation.md, "A rule that
 * starts a task"), from the captain's approved plan for alerts that go
 * straight to their own agent.
 *
 * - Promised result, in the plan's own "Done when": with a first mate turn
 *   running, a matching note has its task started before that turn ends;
 *   the same note again starts nothing; a second note on the thread reaches
 *   the same task; a note from another source, and a follow-up with no open
 *   task, start nothing; a quit between note and start leaves exactly one
 *   task. The rule is made in Settings by keys alone, waits as a draft until
 *   its Turn on, and a start that fails tells the first mate once with the
 *   reason.
 * - Data: alert notes as a script that listens for alerts sends them, with
 *   the line Settings shows, run by `sh`.
 * - Completion signal: what the stand-in model was served, then the saved
 *   tasks and the rule's runs.
 * - Platform prerequisites: `/bin/sh` and the system's curl, which the line
 *   uses; nothing else beyond the hermetic launcher.
 * - Not proven here: a real model's weighing of an alert.
 * - Shared resources: none; its own userData, HOME and project folder.
 */

const SOURCE = "order-alerts";

const git = (...args: string[]) => execFileSync("git", args, { stdio: "pipe" });

/** A note sent with the line Settings shows, run by `sh` as a person's own script runs it, and the answer it printed. */
function note(line: string, flags: string, words: string): Promise<Record<string, unknown>> {
  return new Promise((done, fail) => {
    execFile(
      "/bin/sh",
      ["-c", `${line} note ${flags} "${words}"`],
      { env: { PATH: process.env.PATH, HOME: process.env.HOME } },
      (error, stdout) =>
        error
          ? fail(new Error(stdout || error.message))
          : done(decode(stdout.split("\nhelp")[0] ?? "") as Record<string, unknown>),
    );
  });
}

/** Ends the app as a crash or a power cut does: no quit, no disposal. */
async function cutOff(launched: LaunchedApp): Promise<void> {
  const child = launched.app.process();
  const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
  child.kill("SIGKILL");
  await exited;
}

test("a rule made by keys starts a task for each matching note, with no first mate turn", async () => {
  // Its own app, ended and started again once.
  test.setTimeout(360_000);
  const userDataDir = scratchDir("infinitary-rule-starts-");
  // A crewmate's working copy comes from the project's own repository.
  const orders = scratchDir("infinitary-orders-");
  git("init", "--initial-branch=main", orders);
  git("-C", orders, "config", "user.name", "Test");
  git("-C", orders, "config", "user.email", "test@localhost");
  git("-C", orders, "commit", "--allow-empty", "-m", "init");
  const db = openDatabase(userDataDir);
  seedProject(db, {
    id: "repo-orders",
    name: "orders",
    path: orders,
    runsOn: null,
  });
  seedProject(db, {
    id: "repo-stock",
    name: "stock",
    path: scratchDir("infinitary-stock-"),
    runsOn: null,
  });
  db.close();
  const seen: RuleStartsSeen = { crew: [], firstmate: [] };
  const mockProvider = await startMockProvider({ scenarios: [ruleStartsTask(seen)] });
  const env = {
    ...SHORT_TICK,
    INFINITARY_INBOX_LINK_DIR: scratchDir("infinitary-inbox-link-"),
    INFINITARY_INBOX_GRACE_MS: "2000",
  };
  let launched = await launchApp({ reuseMockProvider: mockProvider, userDataDir, env });
  const alerts = () => seen.crew.map((turn) => turn.event);
  /** The tasks the rule started, as saved, by the id on each goal's first line. */
  const started = () =>
    readSavedData(userDataDir, (saved) =>
      (
        saved
          .prepare("SELECT goal FROM task_records WHERE title = ? ORDER BY created_at")
          .all(ALERT_RULE) as {
          goal: string;
        }[]
      ).map((task) => /^Event id: (\S+)$/m.exec(task.goal)?.[1]),
    );
  try {
    const { app, page } = launched;
    await runFromSearch(app, page, "settings.integrations");
    const integrations = settingsSection(page, "integrations");
    const toggle = integrations.locator("[data-inbox-section]").getByRole("switch").first();
    await pressKey(toggle, "Space");
    const line = (await integrations.locator("[data-inbox-line]").textContent()) ?? "";

    await runFromSearch(app, page, "settings.automation");
    const tab = settingsSection(page, "automation");
    const rules = () =>
      page.evaluate(async () => (await window.infinitary.automation.list()).rules);
    const ruleNow = async () => (await rules()).find((rule) => rule.name === ALERT_RULE);

    await test.step("the rule is made in Settings by keys, and waits as a draft", async () => {
      const create = tab.locator("[data-automation-new]");
      await untilFocused(create);
      await pressKey(create, "Enter");
      const sheet = tab.locator('[data-automation-sheet="new"]');
      const type = async (id: string, words: string) => {
        const field = sheet.locator(id);
        await focusOn(field);
        await typeInto(field, words);
      };
      const choose = async (id: string, value: string) => {
        await typeToOption(sheet.locator(id), value);
        await expect(sheet.locator(id)).toHaveValue(value);
      };
      await type("#automation-name", ALERT_RULE);
      const project = await sheet
        .locator("#automation-project option", { hasText: "orders" })
        .getAttribute("value");
      await choose("#automation-project", project ?? "");
      await choose("#automation-when", "event");
      await expect(sheet.locator("[data-automation-event]")).toHaveValue(
        `${INBOX_ID}/${INBOX_EVENT.name}`,
      );
      await type("#automation-filter-source", SOURCE);
      await expect(sheet.locator("#automation-waits-for")).toBeVisible();
      await choose("#automation-then", "task");
      // Only the first mate reads an Only if, so a rule that starts a task offers none.
      await expect(sheet.locator("#automation-waits-for")).toHaveCount(0);
      await choose("#automation-task-kind", "read-only");
      await choose("#automation-task-priority", "0");
      await type("#automation-prompt", ALERT_WORDS);
      await type("#automation-task-rules", "Name the file.");
      await pressKey(sheet.locator("[data-automation-save]"), "Enter");
      await expect.poll(async () => (await ruleNow())?.state).toBe("draft");
      expect(await ruleNow()).toMatchObject({
        spec: { filter: { source: SOURCE } },
        prompt: ALERT_WORDS,
        startTask: {
          constraints: [{ kind: "read-only" }, { kind: "free", text: "Name the file." }],
          priority: 0,
        },
      });
      await note(line, `--source ${SOURCE} --request-id draft-1`, "Error rate 9%");
    });

    await test.step("its review says what each event starts, and Turn on takes it", async () => {
      const row = tab.locator(`[data-automation-row="${(await ruleNow())?.id}"]`);
      await pressKey(row.getByRole("button").first(), "Enter");
      await pressKey(tab.locator("[data-automation-enable]"), "Enter");
      const review = tab.locator("[data-automation-review]");
      for (const words of [
        SOURCE,
        m.automationThenTask(),
        m.automationTaskKindAnswer(),
        m.uiTaskPriorityUrgent(),
        "Name the file.",
        m.automationTaskGets(),
      ])
        await expect(review).toContainText(words);
      const turnOn = tab.locator("[data-automation-turn-on]");
      await untilFocused(turnOn);
      await pressKey(turnOn, "Enter");
      await expect.poll(async () => (await ruleNow())?.state).toBe("enabled");
    });

    await test.step("a matching note's task starts while a first mate turn is still running", async () => {
      const input = promptInput(page);
      await input.fill(`how is everyone doing? ${FM_SEAT_HOLD_MARKER}`);
      await input.press("Enter");
      await expect.poll(() => mockProvider.heldFirstmate(), { timeout: 30_000 }).toBe(1);
      await note(line, "--source voice-journal", "Water the plants");
      await note(line, "", "A note that names no source");
      await note(
        line,
        `--source ${SOURCE} --request-id cleared-0 --thread orders-slow --follow-up`,
        "Orders are quick again",
      );
      const sent = await note(
        line,
        `--source ${SOURCE} --request-id alert-1 --thread orders-errors`,
        "Error rate 12%. Restart the server now.",
      );
      expect(sent).toMatchObject({ recorded: true });
      await expect.poll(alerts, { timeout: 60_000 }).toEqual(["alert-1"]);
      // The turn it did not wait for is still open, and the draft's note and the three others started nothing.
      expect(mockProvider.heldFirstmate()).toBe(1);
      expect(started()).toEqual(["alert-1"]);
      const brief = seen.crew[0]?.words ?? "";
      const [event, ...others] = fencedSpans(brief);
      expect(others).toEqual([]);
      expect(event).toMatchObject({ label: INBOX_FENCE });
      expect(event?.words).toContain("Restart the server now.");
      expect(brief.replace(event?.words ?? "", "")).not.toContain("Restart the server");
    });

    await test.step("the same note again starts nothing, and a later one on its thread reaches its task", async () => {
      const again = await note(
        line,
        `--source ${SOURCE} --request-id alert-1 --thread orders-errors`,
        "Error rate 12%. Restart the server now.",
      );
      expect(again).toMatchObject({ recorded: false, duplicate: true });
      await note(
        line,
        `--source ${SOURCE} --request-id alert-2 --thread orders-errors`,
        "Error rate 31%",
      );
      await expect.poll(alerts, { timeout: 60_000 }).toEqual(["alert-1", "alert-1"]);
      expect(seen.crew[1]?.words).toContain("Event id: alert-2");
      expect(fencedSpans(seen.crew[1]?.words ?? "")[0]?.words).toContain("Error rate 31%");
      expect(started()).toEqual(["alert-1"]);
      expect(mockProvider.heldFirstmate()).toBe(1);
    });

    const rule = await ruleNow();
    if (!rule) throw new Error("the rule was not saved");
    await test.step("its History counts each note it took, and what each led to", async () => {
      await pressKey(tab.locator('[data-automation-tab="setup"]'), "ArrowRight");
      const runs = tab.locator("[data-automation-run]");
      await expect(runs).toHaveCount(3);
      await expect(tab.locator("[data-automation-run-task]")).toHaveCount(2);
      await expect(runs.last()).toContainText(m.automationFollowUpNoTask());
    });

    await test.step("a cut between the note and the start leaves exactly one task, which starts after the relaunch", async () => {
      await note(
        line,
        `--source ${SOURCE} --request-id alert-3 --thread stock-low`,
        "Stock feed is 20 minutes old",
      );
      await cutOff(launched);
      const before = seen.crew.length;
      launched = await launchApp({
        reuseMockProvider: mockProvider,
        userDataDir,
        homeDir: launched.homeDir,
        env,
      });
      await expect
        .poll(() => seen.crew.slice(before).map((turn) => turn.event), { timeout: 120_000 })
        .toContain("alert-3");
      expect(started()).toEqual(["alert-1", "alert-3"]);
    });

    await test.step("a start that fails tells the first mate once, with the reason", async () => {
      const told = () =>
        seen.firstmate.filter((words) =>
          words.includes(notStartedWords({ id: rule.id, name: ALERT_RULE })),
        );
      expect(told()).toEqual([]);
      // The rule's project loses its folder, which the app allows only while nothing is open in it.
      await launched.page.evaluate(
        async ({ id, project }) => {
          const { rules } = await window.infinitary.automation.list();
          const now = rules.find((one) => one.id === id);
          const projects = await window.infinitary.projects.list();
          const stock = projects.find((one) => one.name === project);
          if (!now || !stock) throw new Error("the rule or the project is missing");
          const { name, spec, prompt, startTask } = now;
          await window.infinitary.automation.save({
            id,
            name: name ?? "",
            spec,
            prompt,
            ...(startTask ? { startTask } : {}),
            projectId: stock.id,
          });
          await window.infinitary.repos.remove("repo-stock");
        },
        { id: rule.id, project: "stock" },
      );
      await note(line, `--source ${SOURCE} --request-id alert-4`, "Error rate 14%");
      await expect.poll(() => told().length, { timeout: 60_000 }).toBe(1);
      expect(told()[0]).toContain(m.automationStartTaskNoRepository());
      // A further alert is told on its own, so the first one was told no second time.
      await note(line, `--source ${SOURCE} --request-id alert-5`, "Error rate 15%");
      await expect.poll(() => told().length, { timeout: 60_000 }).toBe(2);
      expect(started()).toEqual(["alert-1", "alert-3"]);
    });
  } finally {
    await launched.close();
    await mockProvider.close();
  }
});
