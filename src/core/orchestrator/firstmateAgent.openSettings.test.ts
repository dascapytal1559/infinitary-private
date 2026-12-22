/**
 * The `visible_settings_hint` line on a first mate turn (docs/composer.md,
 * "What is on screen"). Intent: the captain's ask, "when I have settings open
 * … can you see the exact rule and the exact things I'm looking at", and the
 * approved plan: the window sends a page and an id, the title is read here,
 * and a message that waits keeps the place it was sent from.
 */

import { listedForkFeatures } from "@shared/forkFeatures";
import type { SettingsShow } from "@shared/showActions";
import { describe, expect, it, vi } from "vitest";
import { setupWithFlagship } from "../../../tests/helpers/firstmateFlagship";
import {
  decodeContext,
  drained,
  type FakeSession,
  fakeClockEachTest,
  setup,
  tick,
} from "../../../tests/helpers/firstmateHarness";
import type { KnowledgeService } from "../knowledge/knowledgeService";
import { openSettingsLookup } from "./openSettings";

// The product spawns runs at this run's own priority (tests/helpers/unclampedQos.ts).
vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

fakeClockEachTest();

const REST = "otherwise it is not necessarily the topic. It grants nothing";

const lookup = (knowledge: KnowledgeService) =>
  openSettingsLookup({
    knowledge,
    scheduler: {
      saved: (id) =>
        id === "rule-weekly"
          ? { id, name: "Weekly review", prompt: "Review the week", schedule: null }
          : undefined,
    } as Parameters<typeof openSettingsLookup>[0]["scheduler"],
    tasks: { projects: { get: () => undefined } } as unknown as Parameters<
      typeof openSettingsLookup
    >[0]["tasks"],
    repos: { get: () => undefined },
    devices: () => [],
    programs: () => ({}) as never,
    forkFeatures: listedForkFeatures,
    runbooks: () => [
      { id: "casual-projects", name: "Casual projects", description: "", enabled: true },
    ],
  });

async function hintFor(settings: SettingsShow): Promise<unknown> {
  const { agent, session, knowledge } = setup({ openSettings: lookup });
  knowledge?.directions.change({
    op: "add",
    id: "plain-words",
    scope: "captain",
    title: "Measure before adding a limit",
    text: "Before adding any limit, measure what it would cap and say the number.",
    reason: "The captain said so.",
    heard: { from: "turn" },
  });
  void agent.converse({ text: "make this rule cover timeouts", settings });
  await drained(session, 1);
  return decodeContext(session.prompts[0] as string).visible_settings_hint;
}

describe("the open Settings place on a first mate turn", () => {
  it("names the open feature by the name FORK.md gives it, and says what this feature means", async () => {
    expect(await hintFor({ section: "fork", item: "project-suns" })).toBe(
      `Settings → Features with feature "Project suns" (project-suns) open was in front as the captain sent this, and a label beside their message named it. "This feature" and words like it mean it; ${REST}`,
    );
  });

  // INF-489's approved plan: an open runbook is an item a message names, as an open program is.
  it("names the open runbook by its name, and says what this runbook means", async () => {
    expect(await hintFor({ section: "runbooks", item: "casual-projects" })).toBe(
      `Settings → Runbooks with runbook "Casual projects" (casual-projects) open was in front as the captain sent this, and a label beside their message named it. "This runbook" and words like it mean it; ${REST}`,
    );
  });

  it("names the open rule by its title and id, and says what this rule means", async () => {
    expect(await hintFor({ section: "knowledge", item: "d:plain-words" })).toBe(
      `Settings → Knowledge with direction "Measure before adding a limit" (d:plain-words) open was in front as the captain sent this, and a label beside their message named it. "This rule" and words like it mean it; ${REST}`,
    );
  });

  it("names an automation as the rule Settings calls it", async () => {
    expect(await hintFor({ section: "automation", item: "rule-weekly" })).toBe(
      `Settings → Automation with automation "Weekly review" (rule-weekly) open was in front as the captain sent this, and a label beside their message named it. "This rule" and words like it mean it; ${REST}`,
    );
  });

  it("names the page alone for a rule it does not hold, and for a secret whatever the message carries", async () => {
    const page = (name: string) =>
      `Settings → ${name} was in front as the captain sent this, and a label beside their message named it. "This page" and words like it mean it; ${REST}`;
    expect(await hintFor({ section: "knowledge", item: "d:gone" })).toBe(page("Knowledge"));
    expect(await hintFor({ section: "secrets", item: "website-staging" })).toBe(page("Secrets"));
    expect(await hintFor({ section: "fork", item: "gone" })).toBe(page("Features"));
    expect(await hintFor({ section: "runbooks", item: "gone" })).toBe(page("Runbooks"));
    expect(await hintFor({ section: "jobs-and-programs" })).toBe(page("Programs"));
  });

  it("serves no line for a message sent with Settings away", async () => {
    const { agent, session } = setup({ openSettings: lookup });
    void agent.converse("what is running?");
    await drained(session, 1);
    expect(decodeContext(session.prompts[0] as string)).not.toHaveProperty("visible_settings_hint");
  });

  it("keeps each waiting message's own place while the first mate is paused", async () => {
    const t = setupWithFlagship({
      accounts: [{ id: "acct_w", providerId: "openai-codex", label: "Work", enabled: true }],
    });
    t.setHeadroom("acct_w", 50);
    await t.agent.converse("first");
    const session = t.sessions[0] as FakeSession;
    session.resolveNextPrompt();
    await tick();
    t.setHeadroom("acct_w", 0);
    await t.agent.converse({
      text: "explain this page",
      settings: { section: "subscriptions" },
    });
    await t.agent.converse("what is running?");
    await t.agent.converse({ text: "and this one", settings: { section: "devices" } });
    expect(session.prompts).toHaveLength(1);

    t.setHeadroom("acct_w", 90);
    t.agent.onQuotaRefreshed();
    await drained(session, 2);
    expect(decodeContext(session.prompts[1] as string).visible_settings_hint).toEqual([
      `Settings → Intelligence was in front as the captain sent "explain this page", and a label beside their message named it. "This page" and words like it mean it; ${REST}`,
      `Settings → Devices was in front as the captain sent "and this one", and a label beside their message named it. "This page" and words like it mean it; ${REST}`,
    ]);
  });
});
