import { chmodSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { fakeHost } from "../../tests/helpers/bootedCore";
import { disposableCustody } from "../../tests/helpers/disposableCustody";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import { type Core, startCore } from "./index";
import { keptRoot } from "./tasks/taskStops";

/**
 * The approved plan's "Make each a card the first mate puts up when the captain
 * asks, whose press runs the change under the captain's own consent", through
 * the home's own card stack and dispatcher.
 */

// This file chains real git and is not about the utility-QoS clamp, so what
// the product spawns runs at this run's own priority (tests/helpers/unclampedQos.ts).
vi.mock("./utilityQos", async (importOriginal) =>
  (await import("../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

let core: Core;
beforeAll(async () => {
  core = await startCore({
    ...fakeHost(scratchDir("setting-press-")).host,
    secrets: {
      custody: disposableCustody(),
      authentication: { available: async () => true, confirm: async () => true },
    },
  });
  core.services.ticker.stop();
}, 60_000);
afterAll(() => core.dispose());

const isOn = () => core.services.loadScheduler.isOn(null);
async function offerScheduler(on: boolean) {
  const { cardId } = await core.services.settingPress.propose("device-scheduler", {
    deviceId: null,
    on,
  });
  const card = core.services.supervisor.cards.snapshot().find((each) => each.id === cardId);
  const button = card?.actions.find((action) => action.default);
  if (!card || !button) throw new Error("The scheduler's card has no button.");
  return { card, button };
}

it("turns the scheduler on by the captain's press, and by neither a card's script nor a call", async () => {
  const { card, button } = await offerScheduler(true);
  const { cardActions } = core.services.supervisor;
  for (const source of ["frame", "voice"] as const)
    expect(() => cardActions.act(card.id, button.id, source)).toThrow();
  expect(isOn()).toBe(false);

  cardActions.act(card.id, button.id);
  const lines = async () =>
    (await core.dispatch("inf:feed:recent", [])).filter((line) =>
      line.text.includes("System resource scheduler"),
    );
  // The switch reads on before its file is saved, and the line comes only after that.
  await expect.poll(async () => (await lines()).length).toBe(1);
  expect(isOn()).toBe(true);
});

it("changes nothing when an earlier change in line made the press's facts untrue", async () => {
  await core.dispatch("inf:devices:set-scheduler", [null, true, true]);
  const { card, button } = await offerScheduler(false);
  // In line first, and not yet run as the captain presses.
  const first = core.dispatch("inf:devices:set-scheduler", [null, false, true]);
  core.services.supervisor.cardActions.act(card.id, button.id);
  await first;
  const now = () => core.services.supervisor.cards.snapshot().find((each) => each.id === card.id);
  await expect.poll(() => now()?.actions.length).toBe(0);
  expect(isOn()).toBe(false);
});

// INF-19703's review: a change made while the disk confirms no save read as failed, so the press's
// card came back saying that nothing changed; and what a press starts saves after the press
// answered, so nobody heard that a power cut could undo it.
it("changes the setting by a press the disk did not confirm, says so, and brings no card back", async () => {
  const wanted = !isOn();
  const { card, button } = await offerScheduler(wanted);
  const start = vi.spyOn(core.services.settingPress, "start");
  let said = 0;
  const off = core.events.subscribe((channel) => {
    if (channel === "inf:save:unconfirmed") said += 1;
  });
  const log = join(core.services.paths.userData, "firstmate.db-wal");
  chmodSync(log, 0o000);
  try {
    // The press's own answer goes nowhere here; what it asked for in turn is under test.
    core.services.supervisor.cardActions.act(card.id, button.id);
    await expect.poll(() => start.mock.results.length).toBe(1);
    await start.mock.results[0]?.value;
  } finally {
    chmodSync(log, 0o600);
    start.mockRestore();
    off();
  }
  expect(isOn()).toBe(wanted);
  expect(said).toBe(1);
  expect(core.services.supervisor.cards.snapshot().map((each) => each.id)).not.toContain(card.id);
});

it("forgets a kept job by the captain's press", async () => {
  const jobs = core.services.leftovers.keptJobs;
  const folder = join(keptRoot(core.services.paths.crewmatesDir), "task-8-s1");
  mkdirSync(folder, { recursive: true });
  jobs.record(
    [
      {
        id: "s1",
        label: "Weekly photo sync",
        check: "true",
        remove: "exit 3",
        folder,
        account: "captain",
      },
    ],
    { computer: null, task: "task-8", key: "INF-8" },
  );
  const forget = () => core.services.settingPress.propose("kept-job-forget", { id: "task-8-s1" });
  // Its remove was never tried, so Settings offers no Forget either.
  await expect(forget()).rejects.toThrow();
  await core.dispatch("inf:automation:kept-remove", ["task-8-s1"]);
  const { cardId } = await forget();
  const card = core.services.supervisor.cards.snapshot().find((each) => each.id === cardId);
  const button = card?.actions.find((action) => action.default);
  core.services.supervisor.cardActions.act(cardId, button?.id ?? "");
  await expect.poll(() => jobs.list()).toEqual([]);
});

/**
 * The captain's ask that the first mate and the crew can remove a saved secret for them, whose
 * settled plan leaves the forgetting to the press of its card alone: only the home's own press
 * forgets without the row's question, and only while what its card says still holds.
 */
it("forgets a secret at once only for its card's own press, never for what a request says", async () => {
  const ref = "fastmail-app";
  const secrets = () => core.dispatch("inf:secrets:view", []);
  const refs = async () => (await secrets()).entries.map((entry) => entry.ref);
  await core.dispatch("inf:secrets:entry", [
    {
      ref,
      label: "Fastmail app password",
      value: "invented-fastmail",
      expectedVersion: 0,
      expectedRevision: null,
      environment: "",
    },
  ]);
  const [entry] = (await secrets()).entries;
  if (!entry) throw new Error("The secret was not kept.");
  const { version, revision } = entry;
  for (const actor of [{ kind: "captain" }, { kind: "captain", view: "air" }] as const)
    await expect(
      core.dispatch(
        "inf:secrets:action",
        [{ kind: "forget", ref, asked: { version, revision } } as never],
        actor,
      ),
    ).rejects.toThrow("malformed request");
  expect((await core.dispatch("inf:secrets:action", [{ kind: "forget", ref }])).question).toEqual(
    expect.objectContaining({ about: { kind: "forget", ref } }),
  );
  await expect(
    core.dispatch("inf:secrets:action", [{ kind: "forget", ref }], {
      kind: "captain",
      forgets: {
        version,
        revision,
        stillStands: () => {
          throw new Error("Another connection holds a copy now.");
        },
      },
    }),
  ).rejects.toThrow("Another connection holds a copy now.");
  expect(await refs()).toEqual([ref]);

  const { cardId } = await core.services.settingPress.propose("secret-forget", { ref });
  const card = core.services.supervisor.cards.snapshot().find((each) => each.id === cardId);
  const button = card?.actions.find((action) => action.default);
  // An open Settings reads Secrets again only when it is told to.
  let shown = [ref];
  const off = core.events.subscribe((channel) => {
    if (channel === "inf:secrets:changed") void refs().then((now) => (shown = now));
  });
  core.services.supervisor.cardActions.act(cardId, button?.id ?? "");
  await expect.poll(() => shown).toEqual([]);
  off();
  const lines = async () =>
    (await core.dispatch("inf:feed:recent", [])).filter((line) =>
      line.text.includes("Fastmail app password"),
    );
  await expect.poll(async () => (await lines()).length).toBe(1);
});

/**
 * The captain's ask that they can have the first mate's own computer built and restarted
 * to latest from where they sit, settled as the app's card whose press alone starts it:
 * the press confirms in the captain's name, and no request can claim it.
 */
it("restarts this computer to latest by its card's press, and by no request", async () => {
  const updates = core.services.updateChecker;
  const had = updates.toLatest;
  const running = "b".repeat(40);
  const main = "a".repeat(40);
  let minted = 0;
  const started: { offer: string; target: string; from: string }[] = [];
  updates.toLatest = {
    state: () => ({ running, main, ahead: true }),
    underWay: () => false,
    offer: async () => ({
      offer: {
        id: `offer-${++minted}`,
        target: main,
        running,
        built: false,
        stops: { tasks: [], jobs: 0 },
        expiresAt: Date.now() + 600_000,
        waitMinutes: 30,
      },
      problem: null,
    }),
    start: (asked, from) => {
      started.push({ offer: asked.offer, target: asked.target, from });
      return { started: true, problem: null };
    },
  };
  try {
    const { offer } = await core.dispatch("inf:home-update:restart-offer", []);
    const asked = { offer: offer?.id ?? "", target: main, running };
    expect((await core.dispatch("inf:home-update:restart", [asked])).started).toBe(false);
    await expect(
      core.dispatch("inf:home-update:restart", [asked, true] as never, { kind: "captain" }),
    ).rejects.toThrow("malformed request");

    const { cardId } = await core.services.settingPress.propose("home-restart", {});
    const card = core.services.supervisor.cards.snapshot().find((each) => each.id === cardId);
    const button = card?.actions.find((action) => action.default);
    expect(card?.title).toContain("aaaaaaa");
    core.services.supervisor.cardActions.act(cardId, button?.id ?? "");
    await expect.poll(() => started.length).toBe(1);
    expect(started).toEqual([
      {
        offer: `offer-${minted}`,
        target: main,
        from: core.services.devices.names.own() ?? core.services.ownComputerName,
      },
    ]);
  } finally {
    updates.toLatest = had;
  }
});
