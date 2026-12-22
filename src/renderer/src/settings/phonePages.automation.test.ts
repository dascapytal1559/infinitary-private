import {
  AUTOMATION_UNREADABLE,
  automationRuleSchema,
  automationRunSchema,
} from "@shared/automation";
import { inLanguage } from "@shared/i18n/current";
import * as m from "@shared/i18n/messages.generated";
import type { IntegrationsView } from "@shared/integrations";
import { describe, expect, it } from "vitest";
import { automationStoppedNote } from "./automationWords";
import { automationPage, automationRulePage } from "./phonePages";

const NOW = Date.UTC(2026, 10, 12, 18, 0);

/**
 * The phone's Settings → Automation said a rule's state and that the rules
 * cannot be read in English whatever the phone's language; both read in the
 * phone's language (docs/ios.md, "Settings pages in the computer's words").
 * Fixture: one rule in each state as the home lists them, parsed by the
 * published schema, in the list the core answers once a read fails: the
 * rules as last read, marked unreadable with the core's own reason.
 */
describe("the phone's Automation page in Arabic", () => {
  const rule = (id: string, state: string, extra: Record<string, unknown> = {}) =>
    automationRuleSchema.parse({
      id,
      name: id,
      state,
      spec: { kind: "weekly", days: [1], hour: 9, minute: 30, timeZone: "America/Los_Angeles" },
      prompt: "List the packages with a newer version and what each update changes.",
      revision: 1,
      nextFire: null,
      lastFired: null,
      captainRequested: true,
      ...extra,
    });
  const running = rule("running", "enabled", { nextFire: NOW + 3_600_000 });
  const rules = [
    running,
    rule("paused", "paused"),
    rule("draft", "draft"),
    rule("done", "completed", { spec: { kind: "once", at: NOW - 3_600_000 }, lastFired: NOW }),
  ];
  const ar = <T>(words: () => T) => inLanguage("ar", words);

  it("says that the rules cannot be read, and each stopped rule's state, in Arabic", () => {
    const page = ar(() =>
      automationPage({
        list: { state: "unavailable", reason: AUTOMATION_UNREADABLE, rules },
        home: "Studio",
      }),
    );
    expect(page.unreadable).toBe(ar(m.settingsAutomationUnreadable));
    expect(page.rules.slice(1).map((row) => row.next.value)).toEqual([
      ar(m.automationStatePaused),
      ar(m.automationStateDraft),
      ar(m.automationStateCompleted),
    ]);
  });

  it("names a running rule's state on its page in Arabic", () => {
    const page = ar(() =>
      automationRulePage({
        rule: running,
        dates: [],
        runs: [],
        projects: [],
        integrations: null,
        home: "Studio",
        now: NOW,
      }),
    );
    expect(page.state).toBe(ar(m.automationStateEnabled));
  });
});

/**
 * A rule its connection's Use on keeps out waits for Use on, not for its
 * integration to be picked again, and saving it changes nothing
 * (docs/automation.md, "Events"; docs/integrations.md, "Use on"). Fixture: an
 * event rule as the home lists it once each stop applies, with the core's
 * own `stopped` words, parsed by the published schema.
 */
describe("the phone's Automation page for a waiting event rule", () => {
  const waiting = (stopped: string, stoppedBy: "connection" | "use-on") =>
    automationRuleSchema.parse({
      id: `waiting-${stoppedBy}`,
      name: "Triage new items",
      state: "enabled",
      spec: { kind: "event", integration: "Notes", event: "note_added" },
      prompt: "Triage these: {{events}}",
      projectId: "home-site",
      revision: 2,
      nextFire: null,
      lastFired: null,
      captainRequested: true,
      stopped,
      stoppedBy,
    });
  const limited = waiting(
    "Notes's Use on lists only some projects, so a rule that listens to it needs one of them as its project. The captain changes Use on in Settings → Integrations.",
    "use-on",
  );
  const lost = waiting(
    "Its integration was removed or replaced, so it waits until its integration is picked again.",
    "connection",
  );
  const page = (rule: typeof limited) =>
    automationRulePage({
      rule,
      dates: [],
      runs: [],
      projects: [],
      integrations: null,
      home: "Studio",
      now: NOW,
    });

  it("names Use on, where it changes, and no pick again, for a rule Use on keeps out", () => {
    expect(
      automationPage({ list: { state: "ready", rules: [limited] }, home: "Studio" }).rules[0]?.when,
    ).toBe("Waiting for its integration's Use on to list its project");
    expect(page(limited).notes).toContain(
      "Its integration's Use on keeps this rule's project out, so it reads no events. Change Use on in Settings → Integrations on Studio.",
    );
  });

  it("says the same on the computer's Settings note", () => {
    expect(automationStoppedNote(limited)).toBe(
      "Its integration's Use on in Settings → Integrations keeps this rule's project out, so it reads no events until Use on lists the project or the rule moves to a listed one.",
    );
    expect(automationStoppedNote(lost)).toBe(
      "Its integration was removed or replaced, so it waits until its integration is picked again. Saving it listens to the one picked under When.",
    );
  });

  it("still says to pick the integration again for a rule whose connection was lost", () => {
    expect(
      automationPage({ list: { state: "ready", rules: [lost] }, home: "Studio" }).rules[0]?.when,
    ).toBe("Waiting for its integration to be picked again");
    expect(page(lost).notes).toContain(
      "Its integration was removed or replaced, so it waits until its integration is picked again. Pick its integration again in Settings → Automation on Studio.",
    );
  });
});

/**
 * The approved plan for rules that start a task: "Settings, Automation shows
 * the new ending and the filter, on the computer and the phone." The phone's
 * Turn on is a captain's go for every task the rule starts, so its review
 * says what starts. Fixture: a drafted rule as the home lists it.
 */
describe("the phone's page of a rule that starts a task", () => {
  it("names the ending, the filter and what the task carries, on the page and in the Turn on review", () => {
    const draft = automationRuleSchema.parse({
      id: "order-alerts",
      name: "Order alerts",
      state: "draft",
      spec: {
        kind: "event",
        integration: "inbox",
        event: "event_arrived",
        filter: { source: "order-alerts" },
      },
      prompt: "Find the cause of this alert.",
      projectId: "orders",
      revision: 1,
      nextFire: null,
      lastFired: null,
      captainRequested: false,
      startTask: {
        constraints: [{ kind: "read-only" }, { kind: "free", text: "Name the file." }],
        priority: 0,
      },
    });
    const page = automationRulePage({
      rule: draft,
      dates: [],
      runs: [],
      projects: [{ id: "orders", name: "Orders", archived: false }],
      integrations: {
        integrations: [
          {
            id: "inbox",
            name: "Infinitary Inbox",
            events: [
              {
                name: "event_arrived",
                label: "An event arrives",
                every: 1,
                filters: [{ name: "source", label: "Source" }],
              },
            ],
          },
        ],
      } as unknown as IntegrationsView,
      home: "Studio",
      now: NOW,
    });
    const starts = [
      { term: "Source", value: "order-alerts" },
      {
        term: "Then",
        value:
          "Start a task. Each event starts a task by itself, without your first mate. A later event on the same thread goes to the task still open for it. Once it has its most tasks open, an event goes to your first mate instead.",
      },
      { term: "Kind of work", value: "Answer, changing nothing" },
      { term: "Priority", value: "Urgent" },
      { term: "At most open at once", value: "3" },
      { term: "Rules the task keeps", value: "Name the file." },
    ];
    for (const facts of [page.facts, page.review?.facts ?? []]) {
      const read = facts.map(({ term, value }) => ({ term, value }));
      for (const fact of starts) expect(read).toContainEqual(fact);
      expect(facts.find((fact) => fact.term === "The crewmate gets")?.value).toContain(
        "Find the cause of this alert.",
      );
      expect(facts.map((fact) => fact.term)).not.toContain("Your first mate gets");
    }
  });

  // Kun's sketch for a rule's At most open at once, which the captain chose to build:
  // the run history says "3 open, so this event went to your first mate".
  it("says on a held run why its event went to the first mate", () => {
    const rule = automationRuleSchema.parse({
      id: "order-alerts",
      name: "Order alerts",
      state: "enabled",
      spec: { kind: "event", integration: "inbox", event: "event_arrived" },
      prompt: "Find the cause of this alert.",
      projectId: "orders",
      revision: 1,
      nextFire: null,
      lastFired: NOW,
      captainRequested: true,
      startTask: {},
    });
    const held = automationRunSchema.parse({
      id: 7,
      revision: 1,
      plannedAt: NOW,
      firedAt: NOW,
      catchUp: false,
      missed: 0,
      events: 1,
      heldOpen: 3,
      prompt: "Find the cause of this alert.",
      delivery: "waiting",
      settledAt: null,
      tasks: [],
      cards: [],
    });
    const page = automationRulePage({
      rule,
      dates: [],
      runs: [held],
      projects: [{ id: "orders", name: "Orders", archived: false }],
      integrations: { integrations: [] } as unknown as IntegrationsView,
      home: "Studio",
      now: NOW,
    });
    expect(page.history.runs[0]?.note).toBe("3 open, so this event went to your first mate.");
  });
});
