import { chromium, expect, type Locator, type Page, test } from "@playwright/test";
import * as m from "@shared/i18n/messages.generated";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { claimedPort } from "../helpers/claimedPort";
import { scratchDir } from "../helpers/scratchDirs";
import { conversationView } from "./lastTurn";
import { launchApp } from "./launch";
import { pairTab } from "./pairedBrowser";
import { promptInput } from "./prompt";
import {
  cardLevels,
  LEVELS_NEWS_ASK,
  LEVELS_NEWS_TITLE,
  LEVELS_RAISE_ASK,
  LEVELS_RAISE_TASK,
} from "./scenarios/cardLevels";
import { showCard, shownCard, stageAtRest } from "./stack";

// The captain's approved plan for one level on every card: a card reads
// Decision or Note, the chevrons beside it say Urgent or High, "Urgent first;
// High ahead of Normal inside its kind", and Attention and the Urgent chip
// stop being labels. A kind is one of the stack's bands (`cardPriority`): the
// app's decisions, an agent's, the app's notes, an agent's. So the app's Normal
// card stays ahead of an agent's High one of the same label.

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
    .getByText(/^(Decision|Note|Attention|Urgent|Priority)$/i)
    .first()
    .textContent();
  const mark = card.locator("[data-card-level]");
  if ((await mark.count()) === 0) return `${label}`;
  const { color, wanted } = await mark.evaluate((element) => {
    const level = element.getAttribute("data-card-level");
    const probe = document.createElement("i");
    probe.style.color = level === "urgent" ? "var(--warn)" : "var(--fg-2)";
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
  [PRICE, "Decision Urgent 2"],
  [SIGN_IN, "Decision High 1"],
  [PROJECT, "Decision"],
  [SEARCH, "Decision High 1"],
  [THEME, "Decision"],
  [MERGED, "Note"],
  [EXPORT, "Note High 1"],
  // A note about a high task asks nothing, so it takes no level from it.
  [INDEX, "Note"],
];

// biome-ignore lint/correctness/noEmptyPattern: Playwright fixture signature.
test("every card reads Decision or Note with its level in chevrons, Urgent first and High ahead of Normal in its kind, on the desktop and the phone layout", async ({}) => {
  const userDataDir = scratchDir("infinitary-card-levels-");
  seed(userDataDir);
  const launched = await launchApp({
    userDataDir,
    withMockProvider: true,
    scenarios: [cardLevels],
    env: { INFINITARY_BROWSER_DOOR_PORT: String(await claimedPort()) },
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
      raised.splice(3, 2, [THEME, "Decision High 1"], [SEARCH, "Decision High 1"]);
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

    await test.step("a note the first mate marks High goes up as one", async () => {
      await ask(page, LEVELS_NEWS_ASK);
      await showCard(page, LEVELS_NEWS_TITLE);
      await stageAtRest(page);
      expect(await drawn(shownCard(page, LEVELS_NEWS_TITLE))).toBe("Note High 1");
    });

    // Last, since pairing opens Settings, which takes a row in the list.
    await test.step("the phone layout's card head draws the same, and the narrowest phone keeps both marks whole over a long title", async () => {
      const tab = await browser.newPage({
        viewport: { width: 375, height: 812 },
        hasTouch: true,
        isMobile: true,
      });
      await pairTab(launched.app, page, tab);
      for (const title of [PRICE, EXPORT]) {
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
