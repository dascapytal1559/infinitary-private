import { expect, type Page, test } from "@playwright/test";
import { CardService } from "../../src/core/orchestrator/cardService";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { scratchDir } from "../helpers/scratchDirs";
import { cardBody, cardBodyElement } from "./frames";
import { launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { regionShot } from "./pictures";
import { showCard } from "./stack";

const MINUTE = 60_000;
const CARD_TITLE = "This computer's processor, minute by minute";
const CHART_TASK = "readings-chart";

const MINUTES_QUERY =
  "SELECT minute, readings, cpu_busy_mean, cpu_busy_max, memory_used_mean, memory_total FROM v_computer_readings_v1 WHERE computer_id IS NULL ORDER BY minute";

/** A card whose own script draws one bar per kept minute, busy mean beside busy highest. */
function minutesCardBody(): string {
  return (
    "<p>Minutes kept: <b data-minutes>0</b> <span class='inf-muted' data-refused></span></p>" +
    "<figure aria-label='Processor busy by minute'><div data-bars></div></figure>" +
    "<script>(function () {" +
    `inf.subscribe("sql", { sql: ${JSON.stringify(MINUTES_QUERY)} }, function (value) {` +
    "if (value.refused) { document.querySelector('[data-refused]').textContent = value.refused; return; }" +
    "document.querySelector('[data-minutes]').textContent = String(value.rows.length);" +
    "var bars = document.querySelector('[data-bars]'); bars.textContent = '';" +
    "value.rows.forEach(function (row) {" +
    "var line = document.createElement('div'); line.className = 'inf-row'; line.dataset.minute = String(row.minute);" +
    "var when = new Date(row.minute).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });" +
    "var mean = Math.round(row.cpu_busy_mean * 100), most = Math.round(row.cpu_busy_max * 100);" +
    "var gib = function (bytes) { return (bytes / 1073741824).toFixed(1); };" +
    "line.innerHTML = '<span class=\"inf-mono\">' + when + '</span>' +" +
    "'<span style=\"display:inline-block;height:10px;width:' + (2 * mean) + 'px;background:var(--accent)\"></span>' +" +
    "'<span style=\"display:inline-block;height:10px;width:' + (2 * (most - mean)) + 'px;background:var(--accent-dim)\"></span>' +" +
    "'<span class=\"inf-mono\" data-busy>' + mean + '% mean, ' + most + '% highest</span>' +" +
    "'<span class=\"inf-muted\">' + row.readings + ' readings, ' + gib(row.memory_used_mean) + ' of ' + gib(row.memory_total) + ' GiB used</span>';" +
    "bars.appendChild(line); }); });" +
    "})();</script>"
  );
}

function seed(userDataDir: string): void {
  const db = openDatabase(userDataDir);
  const tasks = new TaskService({ db, strict: true });
  const cards = new CardService({
    now: Date.now,
    tasks,
    cardStore: new CardStore(db),
    syncCaptainGate: () => {},
    closeAnsweredTask: () => false,
    settleFacts: () => undefined,
    followupNotice: () => undefined,
    broadcastCrewCounts: () => {},
    broadcastEvent: () => {},
    broadcastCards: () => {},
    broadcastThread: () => {},
  });
  const chart = seedTask(tasks, {
    id: CHART_TASK,
    title: "Chart this computer's load",
    intent: {
      goal: "Chart this computer's processor use.",
      userWords: "How busy was this computer over the last hour?",
    },
    status: "idle",
  });
  cards.emitCrewmateCard(
    chart.id,
    {
      id: "readings-minutes",
      title: CARD_TITLE,
      body: minutesCardBody(),
      actions: [],
      sql: ["v_computer_readings_v1"],
    },
    "Chart",
  );
  cards.dispose();
  db.close();
}

type Seen = {
  /** The minute the home kept it in, or undefined when it may be either side of a minute's end. */
  minute: number | undefined;
  stamp: string;
  busy: number;
  logicalCpus: number;
  total: number;
  pressure: string | null;
};

const minuteOf = (at: number) => at - (at % MINUTE);

/**
 * What a screen reads of this computer: its fresh reading, if any. The home
 * keeps a reading in the minute its own clock shows when the feed publishes
 * it, some time after `since` (the previous read's start) and before this
 * read answers, so a reading is placed in a minute only when both ends fall in it.
 */
async function homeReading(page: Page, since: number): Promise<Seen | undefined> {
  const view = await page.evaluate(() => window.infinitary.plugins.read("computers.resources", {}));
  const answered = Date.now();
  const reading = view.computers.find((computer) => computer.computerId === null)?.reading;
  if (reading?.status !== "fresh") return undefined;
  const { observation } = reading;
  return {
    minute: minuteOf(since) === minuteOf(answered) ? minuteOf(answered) : undefined,
    stamp: `${observation.epoch}:${observation.sequence}`,
    busy: 1 - observation.cpu.idleFraction,
    logicalCpus: observation.cpu.logicalCpus,
    total: observation.memory.totalBytes,
    pressure: observation.memory.memoryPressure ?? null,
  };
}

type MinuteRow = {
  minute: number;
  computer_id: string | null;
  readings: number;
  cpu_busy_mean: number;
  cpu_busy_max: number;
  logical_cpus: number;
  memory_total: number;
  memory_pressure_worst: string | null;
};

async function keptMinutes(page: Page): Promise<MinuteRow[]> {
  const answer = await page.evaluate(() =>
    window.infinitary.plugins.read(
      "sql",
      {
        sql: "SELECT minute, computer_id, readings, cpu_busy_mean, cpu_busy_max, logical_cpus, memory_total, memory_pressure_worst FROM v_computer_readings_v1 ORDER BY minute",
      },
      { sql: ["v_computer_readings_v1"] as never },
    ),
  );
  if ("refused" in answer) throw new Error(`the view's read was refused: ${answer.message}`);
  return answer.rows as unknown as MinuteRow[];
}

/**
 * INF-766's plan, built for the fork with the captain's "reading while crew
 * works" pick (INF-771): the readings a screen already asks for are kept as
 * one row per minute, with the mean and highest, and a card charts them
 * from `v_computer_readings_v1`.
 */
test("the readings a screen asks for become a kept minute that a card charts", async () => {
  test.setTimeout(240_000);
  const userDataDir = scratchDir("infinitary-computer-readings-");
  seed(userDataDir);
  const launched = await launchApp({ userDataDir });
  try {
    const { app, page } = launched;
    await resizeWindow(app, page, { width: 1280, height: 860 });
    expect(await keptMinutes(page)).toEqual([]);

    // The screen asks every two seconds, as a panel's subscription renews it,
    // until it has seen the readings of one whole minute and that minute is over.
    const seen: Seen[] = [];
    let first: number | undefined;
    let since = Date.now();
    for (;;) {
      const started = Date.now();
      const reading = await homeReading(page, since);
      since = started;
      if (reading && !seen.some((one) => one.stamp === reading.stamp)) seen.push(reading);
      if (reading) first ??= minuteOf(started);
      if (first !== undefined && Date.now() >= first + 2 * MINUTE) break;
      await page.waitForTimeout(2_000);
    }
    const whole = (first as number) + MINUTE;
    const inWhole = seen.filter((one) => one.minute === whole);
    expect(inWhole.length).toBeGreaterThan(0);

    await expect
      .poll(async () => (await keptMinutes(page)).some((row) => row.minute === whole), {
        timeout: 10_000,
      })
      .toBe(true);
    const row = (await keptMinutes(page)).find((one) => one.minute === whole) as MinuteRow;
    expect(row.computer_id).toBeNull();
    // Every reading the screen saw in that minute was counted, and the feed took others between.
    expect(row.readings).toBeGreaterThanOrEqual(inWhole.length);
    expect(row.logical_cpus).toBe(inWhole[0]?.logicalCpus);
    expect(row.memory_total).toBe(inWhole[0]?.total);
    expect(row.cpu_busy_max).toBeGreaterThanOrEqual(Math.max(...inWhole.map((one) => one.busy)));
    expect(row.cpu_busy_mean).toBeLessThanOrEqual(row.cpu_busy_max);
    // The isolated launcher stands in macOS's pressure level as normal, and
    // off a Mac no reading has one, so the minute keeps what the screen saw.
    expect(row.memory_pressure_worst).toBe(inWhole[0]?.pressure);

    await showCard(page, CARD_TITLE);
    const body = cardBody(page, CARD_TITLE);
    await expect(body.locator("[data-refused]")).toHaveText("");
    // A kept minute is no event: the card's read runs again at the next one,
    // such as the task writes crew work makes, here a pin.
    await page.evaluate((id) => window.infinitary.task.pin(id, true), CHART_TASK);
    await expect(body.locator(`[data-minute="${whole}"] [data-busy]`)).toHaveText(
      `${Math.round(row.cpu_busy_mean * 100)}% mean, ${Math.round(row.cpu_busy_max * 100)}% highest`,
    );
    await regionShot(cardBodyElement(page, CARD_TITLE), test.info().outputPath("card.png"));
  } finally {
    await launched.close();
  }
});
