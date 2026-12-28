import { ACTIONS, actionRefusal } from "@shared/actions";
import { parseInvokeRequest } from "@shared/ipc";
import { offeringKey } from "@shared/modelSlots";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { describe, expect, it } from "vitest";
import {
  fakeCrewmate,
  fakeCrewTimersEachTest,
  intentOf,
  reboot,
  setup,
  tick,
  workComputer,
} from "../../../tests/helpers/crewHarness";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { claudeCodingReasoning, claudeReasoningCapabilities } from "../claude/reasoning";
import { PI_CONTROL_PROFILE } from "../pi/controlProfile";
import { QuotaService } from "../quota/quotaService";
import { type AccountModels, ModelSlots } from "../routing/modelSlots";
import { Router } from "../routing/router";
import type { SessionSpec } from "../session/session";
import { openDatabase } from "../storage/db";
import { DecisionStore } from "../storage/decisionStore";
import { SettingsStore } from "../storage/settingsStore";
import { crewEffort } from "./reopenedOn";

// The approved Models board: Normal follows a replacement on Auto, not a model's own High.
it("keeps the home default across restart and uses it on a replacement served by another computer", () => {
  const home = scratchDir("level-reasoning-");
  const opus = { provider: CLAUDE_PROVIDER_ID, id: "claude-opus-5-5" };
  const replacement = { ...opus, id: "claude-opus-5-6" };
  const account: AccountModels = {
    providerId: opus.provider,
    accountId: "studio:personal",
    accountLabel: "Personal",
    place: "Studio",
    models: [opus],
  };
  let db = openDatabase(home);
  const board = () =>
    new ModelSlots({
      settings: new SettingsStore(db),
      accounts: () => [account],
      quotaModels: () => undefined,
      reasoningCapabilities: ({ id }) => claudeReasoningCapabilities(id),
    });
  try {
    const initial = board();
    initial.reconcile();
    const key = offeringKey(opus);
    initial.setSlotMembership(key, "medium", true);
    initial.setReasoning(key, "medium", "high");
    const action = ACTIONS["crew-level-reasoning"];
    const before = initial.view();
    const input = { slot: "medium", level: "high" };
    expect(action.value.parse(input)).toEqual(input);
    const args = action.toRequest(input, before, (path) => path);
    const change = "inf:models:level-reasoning:set";
    expect(action.change).toBe(change);
    const actor = { kind: "firstmate", action: "crew-level-reasoning", wake: "captain" } as const;
    expect(action.tier).toBe("asked");
    expect(actionRefusal(action, actor)).not.toBeNull();
    expect(actionRefusal(action, { ...actor, evidence: "Use High for Normal" })).toBeNull();
    expect(action.value.safeParse({ slot: "medium", level: "persistent" }).success).toBe(false);
    initial.setLevelReasoning(...parseInvokeRequest(change, args));
    const changed = initial.view();
    const trail = action.trailOf?.(args, changed, before);
    expect(trail).toEqual({ slot: "medium", from: "medium", to: "high" });
    expect(action.trailOf?.(args, changed, changed)).toBeNull();
    initial.setSlotMembership(key, "medium", false);
    db.close();
    db = openDatabase(home);
    const slots = board();
    account.models.push(replacement);
    slots.reconcile();
    slots.setSlotMembership(offeringKey(replacement), "medium", true);
    slots.setSlotMembership(key, "medium", true);
    const view = slots.view();
    expect(action.readValue(view)).toEqual({
      defaults: { premium: "xhigh", high: "xhigh", medium: "high", low: "medium" },
    });
    expect(view.models.find((row) => row.id === replacement.id)).toMatchObject({
      place: "Studio",
      reasoning: { medium: { effective: { level: "high" } } },
    });
    const quick = { rigor: "quick" } as const;
    expect(crewEffort(slots, opus, "medium", quick)).toEqual({ thinkingLevel: "high" });
    expect(crewEffort(slots, replacement, "medium", quick)).toEqual({
      thinkingLevel: "high",
      quick: true,
    });
    expect(crewEffort(slots, opus, "medium", { ...quick, override_reasoning: "low" })).toEqual({
      thinkingLevel: "low",
    });
    slots.setLevelReasoning("low", "low");
    slots.setLevelReasoning("medium", null);
    expect(slots.levelReasoning("low")).toBe("low");
    expect(crewEffort(slots, replacement, "medium", {})).toEqual({ thinkingLevel: "medium" });
    expect(slots.reasoningChoice(opus, "medium")).toBe("high");
    slots.setLevelReasoning("medium", "max");
    slots.setReasoning(key, "medium", null);
    const auto = crewEffort(slots, opus, "medium", quick);
    expect(slots.view().models.find((row) => row.id === opus.id)?.reasoning?.medium).toEqual({
      effective: { level: "xhigh", lower: "capped" },
    });
    expect(
      claudeCodingReasoning({
        model: opus,
        thinking: { level: auto.thinkingLevel, quick: auto.quick },
      }),
    ).toEqual({ level: "high", lower: "quick" });
  } finally {
    if (db.open) db.close();
  }
});

describe("a level default follows the task to the computer that reopens it", () => {
  fakeCrewTimersEachTest();

  // Changing a level leaves a running turn alone; the next ordinary open reads the new effort.
  it("opens a named model in Normal at High and reopens it elsewhere at the restored Medium", async () => {
    const model = { provider: CLAUDE_PROVIDER_ID, id: "claude-opus-5-5" };
    const first = fakeCrewmate({ model });
    let router: Router | undefined;
    const home = setup(first, {
      realRouter(db) {
        const settings = new SettingsStore(db);
        const slots = new ModelSlots({
          settings,
          accounts: () => [
            {
              providerId: model.provider,
              accountId: "personal",
              accountLabel: "Personal",
              models: [model],
            },
          ],
          quotaModels: () => undefined,
        });
        slots.setSlotMembership(offeringKey(model), "medium", true);
        slots.setLevelReasoning("medium", "high");
        router = new Router({
          settings,
          slots,
          availableModels: () => [model],
          decisions: new DecisionStore(db),
          quota: new QuotaService({
            db,
            broadcast: () => {},
            refresh: async () => {
              throw new Error("No allowance refresh during a session open");
            },
          }),
        });
        return router;
      },
    });
    const { taskId } = await home.supervisor.intake.commission({
      title: "Settings layout",
      intent: intentOf("Check the layout on Opus"),
      shape: { override_model_id: model.id, rigor_ask: "standard" },
    });
    await tick();
    const settings = new SettingsStore(home.db);
    const board = new ModelSlots({ settings, accounts: () => [], quotaModels: () => undefined });
    board.setLevelReasoning("medium", null);
    expect(home.sessionSpecs.map((spec) => spec.thinking)).toEqual([{ level: "high" }]);
    first.finishPrompt();
    await tick();
    await home.supervisor.disposeAll();
    home.tasks.placement.setDevice(taskId, "studio");
    const next = fakeCrewmate({ model });
    const opened: SessionSpec[] = [];
    const factory = {
      backend: "claude",
      controlProfile: PI_CONTROL_PROFILE,
      open: async (spec: SessionSpec) => {
        opened.push(spec);
        return next;
      },
    };
    const folders = { work: scratchDir("studio-work-"), sessions: scratchDir("studio-sessions-") };
    const machines = workComputer("studio", "Studio", {
      folders: () => folders,
      factories: () => ({ claude: factory, pi: { ...factory, backend: "pi" } }),
      served: async () => ({ accounts: new Map() }),
      servingAccount: () => undefined,
      cutOffOf: () => undefined,
      knows: () => false,
    });
    const fresh = reboot(home, async () => next, { router, machines });
    try {
      await fresh.steer.steerCrewmate(taskId, "Check the narrow window too");
      await tick();
      expect(opened[0]).toMatchObject({ machine: "studio", model, thinking: { level: "medium" } });
    } finally {
      await fresh.disposeAll();
    }
  });
});
