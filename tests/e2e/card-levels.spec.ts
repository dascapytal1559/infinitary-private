import {
  chromium,
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import * as m from "@shared/i18n/messages.generated";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import {
  STOOD_IN_NOTIFICATIONS,
  type StoodInNotification,
} from "../../src/main/host/notificationCenterStandIn";
import { claimedPort } from "../helpers/claimedPort";
import { scratchDir } from "../helpers/scratchDirs";
import { conversationView } from "./lastTurn";
import { launchApp } from "./launch";
import { pairTab } from "./pairedBrowser";
import { promptInput } from "./prompt";
import {
  cardLevels,
  LEVELS_BROKEN_TITLE,
  LEVELS_DOWN_TITLE,
  LEVELS_NEWS_ASK,
  LEVELS_QUICK_TITLE,
  LEVELS_RAISE_ASK,
  LEVELS_RAISE_TASK,
} from "./scenarios/cardLevels";
import { showCard, shownCard, stageAtRest } from "./stack";

// The captain's approved plan for four levels, after their alert policy
// ("disaster: wake me from sleep", "urgent: send me notification", "high:
// merely brings the cards to the front"): a card reads Decision or Note, the
// chevrons beside it say Disaster, Urgent or High, a Disaster comes first, and
// "Urgent and High sort ahead of every Normal card of their kind", whoever
// wrote it. A kind is a decision or a note. Only a Disaster and an Urgent card
// notify, and only a Disaster plays a sound.

type Seed = {
  readonly id: string;
  readonly title: string;
  readonly author?: "firstmate" | "host";
  /** The crewmate's task, and its priority. */
  readonly task?: readonly [title: string, priority: number];
  readonly asks?: true;
  readonly mark?: { priorityCard: true } | { highCard: true };
  /** Minutes before launch the card was raised. */
  readonly ago: number;
};

const PRICE = "The price service is down";
const SIGN_IN = "Sign in to the website host again";
const SEARCH = "Approve the search plan";
const THEME = "Which docs theme should ship?";
const PROJECT = "Set up the harbour project?";
const MERGED = "The harbour page is merged";
const EXPORT =
  "The export you asked to hear about is ready, with every recording from the harbour cameras since the spring";
const INDEX = "The search index is built";

const seeds: readonly Seed[] = [
  { id: "card-index", title: INDEX, task: ["Build the search index", 1], ago: 60 },
  { id: "card-theme", title: THEME, task: [LEVELS_RAISE_TASK, 2], asks: true, ago: 50 },
  { id: "card-project-setup-harbour", title: PROJECT, author: "host", asks: true, ago: 40 },
  { id: "card-auth-website", title: SIGN_IN, author: "host", asks: true, ago: 30 },
  { id: "card-search", title: SEARCH, task: ["Plan the search page", 1], asks: true, ago: 20 },
  { id: "card-landed-harbour", title: MERGED, author: "host", ago: 15 },
  {
    id: "card-export",
    title: EXPORT,
    task: ["Export the archive", 2],
    mark: { highCard: true },
    ago: 10,
  },
  {
    id: "card-price",
    title: PRICE,
    author: "firstmate",
    asks: true,
    mark: { priorityCard: true },
    ago: 5,
  },
];

function seed(userDataDir: string): void {
  const db = openDatabase(userDataDir);
  const tasks = new TaskService({ db, strict: true });
  const cards = new CardStore(db);
  const now = Date.now();
  for (const row of seeds) {
    const author = row.author ?? "crewmate";
    let taskId: string | undefined;
    if (row.task) {
      const [title, priority] = row.task;
      taskId = seedTask(tasks, { id: `task-${row.id}`, title, status: "idle" }).id;
      tasks.updateFields(taskId, { priority }, "host");
    }
    cards.upsert({
      id: row.id,
      title: row.title,
      body: `<p>${row.title}</p>`,
      author,
      meta: author,
      ...(taskId ? { taskId } : {}),
      ...row.mark,
      // As the host raises them (`cardPriority`): the app's decision 40 and note 25, an agent's 30 and 15.
      priority: author === "host" ? (row.asks ? 40 : 25) : row.asks ? 30 : 15,
      status: "ready",
      actions: row.asks
        ? [
            { id: "yes", label: "Go ahead", default: true },
            { id: "no", label: "Leave it" },
          ]
        : [],
      createdAt: now - row.ago * 60_000,
    });
  }
  db.close();
}

const viewSwitch = (page: Page, to: "list" | "stack" | "conversation") =>
  page.locator(`[data-card-view-switch] [data-card-view="${to}"] button`);
const listRows = (page: Page) => page.locator("[data-card-list-resting]").getByRole("option");

/** A drawn card's label and its level: the chevrons' name, count and color as the page computes them. */
async function drawn(card: Locator): Promise<string> {
  const label = await card
    .getByText(/^(Decision|Note|Attention|Disaster|Urgent|Priority)$/i)
    .first()
    .textContent();
  const mark = card.locator("[data-card-level]");
  if ((await mark.count()) === 0) return `${label}`;
  const { color, wanted } = await mark.evaluate((element) => {
    const level = element.getAttribute("data-card-level");
    const probe = document.createElement("i");
    probe.style.color =
      level === "disaster" ? "var(--danger)" : level === "urgent" ? "var(--warn)" : "var(--fg-2)";
    element.append(probe);
    const wanted = getComputedStyle(probe).color;
    probe.remove();
    return { color: getComputedStyle(element).color, wanted };
  });
  expect(color).toBe(wanted);
  return `${label} ${await mark.getAttribute("aria-label")} ${await mark.locator("path").count()}`;
}

async function ask(page: Page, words: string): Promise<void> {
  const input = promptInput(page);
  await expect(input).toBeEnabled({ timeout: 30_000 });
  await input.click();
  await input.fill(words);
  await input.press("Enter");
}

const DRAWN: readonly (readonly [title: string, reads: string])[] = [
  [PRICE, "Decision Disaster 3"],
  [SIGN_IN, "Decision Urgent 2"],
  [SEARCH, "Decision High 1"],
  [PROJECT, "Decision"],
  [THEME, "Decision"],
  [EXPORT, "Note Urgent 2"],
  [MERGED, "Note"],
  // A note about a high task asks nothing, so it takes no level from it.
  [INDEX, "Note"],
];

/** What the app posted to its stood-in Notification Center, each as its words and whether it plays a sound. */
function posted(app: ElectronApplication): Promise<string[]> {
  return app.evaluate(
    (_electron, key) =>
      (
        (globalThis as Record<symbol, unknown>)[Symbol.for(key)] as
          | Omit<StoodInNotification, "click">[]
          | undefined
      )?.map(
        ({ title, body, silent }) =>
          `${title} | ${body.split("\n")[0]} | ${silent ? "silent" : "sound"}`,
      ) ?? [],
    STOOD_IN_NOTIFICATIONS.description ?? "",
  );
}

// biome-ignore lint/correctness/noEmptyPattern: Playwright fixture signature.
test("every card reads Decision or Note with its level in chevrons, a Disaster first and Urgent and High ahead of Normal in their kind, on the desktop and the phone layout, and only Disaster and Urgent notify", async ({}) => {
  const userDataDir = scratchDir("infinitary-card-levels-");
  seed(userDataDir);
  const launched = await launchApp({
    userDataDir,
    withMockProvider: true,
    scenarios: [cardLevels],
    env: {
      INFINITARY_BROWSER_DOOR_PORT: String(await claimedPort()),
      INFINITARY_NOTIFICATIONS_STAND_IN: "1",
    },
  });
  const browser = await chromium.launch();
  try {
    const { page } = launched;
    const listed = async (order: readonly (readonly [string, string])[]) => {
      await viewSwitch(page, "list").click();
      await expect(listRows(page)).toContainText(order.map(([title]) => title));
      const reads: string[] = [];
      for (const row of await listRows(page).all()) reads.push(await drawn(row));
      expect(reads).toEqual(order.map(([, read]) => read));
      await viewSwitch(page, "stack").click();
    };

    await test.step("the list holds the order and draws each card's label and level", async () => {
      await expect(shownCard(page, PRICE)).toBeVisible({ timeout: 30_000 });
      await listed(DRAWN);
    });

    await test.step("each card's head draws the same", async () => {
      for (const [title, reads] of DRAWN) {
        await showCard(page, title);
        await stageAtRest(page);
        expect(await drawn(shownCard(page, title)), title).toBe(reads);
      }
    });

    await test.step("a waiting card's conversation tile draws the same", async () => {
      await viewSwitch(page, "conversation").click();
      await conversationView(page, m.shellConversationCards()).click();
      for (const [title, reads] of DRAWN)
        expect(await drawn(page.getByRole("button", { name: title }).first()), title).toBe(reads);
      await viewSwitch(page, "stack").click();
    });

    await test.step("a task made high moves its waiting card up in its kind and draws the chevron, and the shown card stays", async () => {
      await showCard(page, INDEX);
      await ask(page, LEVELS_RAISE_ASK);
      // The older of two High decisions about high tasks leads.
      const raised = [...DRAWN];
      raised.splice(
        2,
        3,
        [THEME, "Decision High 1"],
        [SEARCH, "Decision High 1"],
        [PROJECT, "Decision"],
      );
      await expect
        .poll(
          () =>
            page.evaluate(async () =>
              (await window.infinitary.cards.list()).map((card: { title: string }) => card.title),
            ),
          { timeout: 30_000 },
        )
        .toEqual(raised.map(([title]) => title));
      await expect(shownCard(page, INDEX)).toBeVisible();
      await listed(raised);
    });

    await test.step("the first mate's marks draw their levels, and only a Disaster, with sound, and an Urgent card notify", async () => {
      await ask(page, LEVELS_NEWS_ASK);
      for (const [title, reads] of [
        [LEVELS_QUICK_TITLE, "Note High 1"],
        [LEVELS_BROKEN_TITLE, "Note Urgent 2"],
        [LEVELS_DOWN_TITLE, "Note Disaster 3"],
      ] as const) {
        await showCard(page, title);
        await stageAtRest(page);
        expect(await drawn(shownCard(page, title)), title).toBe(reads);
      }
      // Nothing for the card whose task was made high above, either. The three went up together, so in either order.
      await expect
        .poll(async () => (await posted(launched.app)).sort())
        .toEqual([
          `Disaster | ${LEVELS_DOWN_TITLE} | sound`,
          `Note | ${LEVELS_BROKEN_TITLE} | silent`,
        ]);
    });

    // Last, since pairing opens Settings, which takes a row in the list.
    await test.step("the phone layout's card head draws the same, and the narrowest phone keeps both marks whole over a long title", async () => {
      const tab = await browser.newPage({
        viewport: { width: 375, height: 812 },
        hasTouch: true,
        isMobile: true,
      });
      await pairTab(launched.app, page, tab);
      for (const title of [PRICE, SIGN_IN, SEARCH, PROJECT, EXPORT]) {
        await showCard(tab, title);
        await stageAtRest(tab);
        expect(await drawn(shownCard(tab, title)), title).toBe(
          new Map(DRAWN.map(([name, reads]) => [name, reads])).get(title),
        );
      }
      await tab.setViewportSize({ width: 320, height: 568 });
      await stageAtRest(tab);
      const head = shownCard(tab, EXPORT);
      for (const part of [head.getByText(/^Note$/i).first(), head.locator("[data-card-level]")]) {
        await expect(part).toBeInViewport({ ratio: 1 });
        expect(await part.evaluate((it) => it.scrollWidth <= it.clientWidth + 1)).toBe(true);
      }
      await tab.close();
    });
  } finally {
    await browser.close();
    await launched.close();
  }
});
