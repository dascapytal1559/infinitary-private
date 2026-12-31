import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import * as m from "../../src/shared/i18n/messages.generated";
import { scratchDir } from "../helpers/scratchDirs";
import { forkCheckout } from "./forkCheckout";
import { launchApp } from "./launch";
import { settingRow } from "./settings";
import { SHOWN_ENTRY, shownCardFrame } from "./stack";
import { pressKey, pressWindowKey } from "./windowKeys";

/**
 * The captain's ask, "a hover quick view, + click bring it in as a card": a
 * press of the update graph's "+N" closes the panel and puts the list of
 * everything a build would bring in front on Home, once however often and
 * wherever it is pressed (FORK.md, "Updating itself"). Data: the built app as
 * a stood-in build of a throwaway checkout whose main has one more change,
 * with a decision already open.
 */

const CARD = "card-build-changes";
const SUBJECT = "feat(crew): hold the rings still";
const NOTE = "Project rings no longer turn.";

function forkBuild() {
  const { resources } = forkCheckout("0.0.1", "0.0.2");
  const { repo } = JSON.parse(readFileSync(join(resources, "fork-build.json"), "utf8")) as {
    repo: string;
  };
  const notes = join(repo, "release-notes", "changes");
  mkdirSync(notes, { recursive: true });
  writeFileSync(
    join(notes, "fork-orbits.json"),
    JSON.stringify({
      entries: [
        {
          id: "fork-orbits",
          kind: "improvement",
          title: "Orbits hold still",
          body: NOTE,
          area: "fork",
          provenance: { origin: "change" },
        },
      ],
      exclusions: [],
    }),
  );
  execFileSync("git", ["-C", repo, "add", "-A"]);
  execFileSync("git", ["-C", repo, "commit", "-q", "-m", SUBJECT]);

  // Inside a scratch folder, so the builds folder beside the data goes with it.
  const userDataDir = join(scratchDir("infinitary-fork-build-changes-"), "data");
  mkdirSync(userDataDir);
  const db = openDatabase(userDataDir);
  new CardStore(db).upsert({
    id: "card-open-decision",
    title: "Which project first?",
    author: "firstmate",
    priority: 30,
    meta: "firstmate",
    body: "<p>Two projects are waiting.</p>",
    actions: [
      { id: "first", label: "First", variant: "secondary" },
      { id: "second", label: "Second", variant: "primary", default: true },
    ],
    status: "ready",
    createdAt: Date.now() - 60_000,
  });
  db.close();
  return { userDataDir, env: { INFINITARY_UPDATE_FORK_RESOURCES: resources } };
}

const shownId = (page: Page) =>
  page.locator(SHOWN_ENTRY).first().getAttribute("data-stage-entry-id");

test("+N lists its commits when pointed at, and a press brings every change up as one card in front", async () => {
  const launched = await launchApp({ ...forkBuild(), withMockProvider: true });
  try {
    const { app, page } = launched;
    await expect.poll(() => shownId(page)).toBe("card-open-decision");
    const notice = page.locator("[data-update-channel]");
    const list = page.locator(`[data-fork-span="${m.updateForkListNew()}"] section`);
    const count = (within: typeof notice) =>
      within.getByRole("button", { name: `+2 ${m.updateForkListNew()}`, exact: true });

    await page.getByRole("button", { name: /Update available/ }).click();
    await count(notice).hover();
    await expect(list).toContainText(SUBJECT);
    await count(notice).click();
    await expect.poll(() => shownId(page)).toBe(CARD);
    await expect(notice).toHaveCount(0);
    await expect(list).toHaveCount(0);
    await expect(shownCardFrame(page).getByText(NOTE).first()).toBeVisible();

    // From Settings the same press leaves for Home, and the card stays the only one.
    await pressWindowKey(app, ",", ["meta"]);
    const version = settingRow(page, "version");
    await pressKey(count(version), "Enter");
    await expect(version).toHaveCount(0);
    await expect.poll(() => shownId(page)).toBe(CARD);
    const cards = await page.evaluate(() => window.infinitary.cards.list());
    expect(cards.map(({ id }) => id).filter((id) => id !== "card-open-decision")).toEqual([CARD]);
  } finally {
    await launched.close();
  }
});
