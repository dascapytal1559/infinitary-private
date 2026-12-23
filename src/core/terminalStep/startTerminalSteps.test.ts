import type { DeviceView } from "@shared/devices";
import type { RequiredAction, RequiredActionOffer } from "@shared/requiredActions";
import {
  type AdministratorStepResult,
  PASSWORD_STEP_OP,
  type PasswordStepPress,
  stepPasswordPress,
  TERMINAL_STEP_OP,
} from "@shared/terminalStep";
import { describe, expect, it } from "vitest";
import {
  fakeCrewmate,
  fakeCrewTimersEachTest,
  setup,
  tick,
} from "../../../tests/helpers/crewHarness";
import { asAView } from "../askedFromAView";
import { ADMINISTRATOR_STEP, TERMINAL_STEP } from "../connection/terminalStepCompatibility";
import { seedTask } from "../tasks/seedTask";
import { startTerminalSteps } from "./startTerminalSteps";

// INF-197's approved plan (docs/required-actions.md, "Run with password"): a computer that
// runs work is sent the password in a secret order, only where the link the order goes on
// lists the change and the order fits it, and the shown card's pass runs once.

fakeCrewTimersEachTest();

const BUILD_BOX = { id: "dev-1", name: "Build box", kind: "work", system: "macos" };
const WINDOWS_PC = { id: "dev-2", name: "Gaming PC", kind: "work", system: "windows" };
const PASSWORD = "correct horse battery staple";

function step(terminal: Partial<NonNullable<RequiredAction["terminal"]>> = {}): RequiredAction {
  return {
    id: "rebuild",
    target: "the build box",
    title: "Rebuild the build box's system",
    consequence: "Until then the build box keeps its old system.",
    instructions: ["Run the command."],
    criterion: "darwin-rebuild exits with status 0.",
    prerequisites: [],
    completion: { kind: "terminal" },
    terminal: {
      command: "darwin-rebuild switch",
      on: [BUILD_BOX.id],
      administrator: true,
      ...terminal,
    },
  };
}

async function filed(
  action: RequiredAction,
  options: { answer?: AdministratorStepResult | Promise<AdministratorStepResult> } = {},
) {
  const h = setup(fakeCrewmate());
  const link = { changes: [TERMINAL_STEP, ADMINISTRATOR_STEP] as string[] };
  const asked: unknown[] = [];
  const steps = startTerminalSteps({
    homeName: () => "Studio",
    tasks: h.tasks,
    supervisor: h.supervisor,
    devices: { list: () => [BUILD_BOX, WINDOWS_PC] as unknown as DeviceView[] },
    workDevices: {
      framing: (_id, channel) => ({ id: 7, spelled: channel, changes: link.changes }),
      ask: async (...sent) => {
        asked.push(sent);
        return options.answer ?? { status: "ran", exit: 0, output: "switched" };
      },
    },
    standIns: {},
    tell: () => {},
  });
  seedTask(h.tasks, { id: "source", title: "Add a flake input", status: "completed" });
  const offer: RequiredActionOffer = {
    cardId: "card-1",
    offerId: "offer-1",
    actions: [action],
  };
  h.tasks.delivery.declareRequiredActions("source", offer, true);
  const row = h.tasks.listOpen().find((record) => record.delivery?.captainAction);
  if (!row) throw new Error("the step filed no task");
  await h.supervisor.watch.sweepGates(Date.now());
  const card = () => h.cardStore.listOpen().find((shown) => shown.taskId === row.id);
  const press = (): PasswordStepPress => {
    const shown = card();
    const offered = shown ? stepPasswordPress(shown) : undefined;
    if (!offered) throw new Error("the card offers no password");
    return offered;
  };
  const run = (from: PasswordStepPress) =>
    steps.runWithPassword({
      task: from.task,
      generation: from.generation,
      pass: from.pass,
      computer: BUILD_BOX.id,
      password: PASSWORD,
    });
  const offersPassword = () =>
    !!card()?.actions.some(
      (entry) => entry.effect?.kind === "host" && entry.effect.op === PASSWORD_STEP_OP,
    );
  return { h, steps, link, asked, card, press, run, offersPassword, row };
}

describe("a password for a computer that runs work", () => {
  it("goes in one secret order on a link that lists the change", async () => {
    const f = await filed(step());
    expect(f.run(f.press())).toEqual({ started: true });
    await tick();
    expect(f.asked).toEqual([
      [
        BUILD_BOX.id,
        "inf:computer:administrator-step",
        [expect.objectContaining({ command: "darwin-rebuild switch", password: PASSWORD })],
        { secret: true },
      ],
    ]);
    expect(f.h.tasks.get(f.row.id)?.status).toBe("done");
  });

  // A step whose run is out read "Backlog · Put off" until its result came back; the record
  // keeps which run it is, so the row can say it runs with the password.
  it("keeps the run on the step as a password run until its result comes back", async () => {
    const f = await filed(step(), { answer: new Promise<AdministratorStepResult>(() => {}) });
    expect(f.run(f.press())).toEqual({ started: true });
    await tick();
    expect(f.h.tasks.get(f.row.id)?.delivery?.captainAction).toMatchObject({
      state: "deferred",
      opened: { computer: BUILD_BOX.id, password: true },
    });
  });

  it("is not sent once the link an order would take is from before the change", async () => {
    const f = await filed(step());
    const shown = f.press();
    f.link.changes = [TERMINAL_STEP];
    expect(f.run(shown)).toEqual({
      started: false,
      words:
        "Build box runs an older Infinitary that cannot take a password. Update it, or use Run in Terminal.",
    });
    expect(f.asked).toEqual([]);
  });

  it("opens a terminal there instead, sudo in front and no password with it", async () => {
    const f = await filed(step(), { answer: { status: "ran", exit: 0, output: "switched" } });
    f.link.changes = [TERMINAL_STEP];
    const arg = f
      .card()
      ?.actions.flatMap((entry) =>
        entry.effect?.kind === "host" && entry.effect.op === TERMINAL_STEP_OP
          ? [entry.effect.arg]
          : [],
      )[0];
    await asAView(
      async () => {
        expect(f.steps.check(arg, f.row.id)).toBeUndefined();
        await f.steps.start(arg);
      },
      { view: BUILD_BOX.id },
    );
    expect(f.asked).toEqual([
      [
        BUILD_BOX.id,
        "inf:computer:terminal-step",
        [expect.objectContaining({ command: "sudo /bin/sh -c 'darwin-rebuild switch'" })],
      ],
    ]);
    expect(f.asked[0]).not.toHaveProperty("2.0.password");
  });

  it("refuses the pass of a card that was offered again after its run", async () => {
    const f = await filed(step(), { answer: { status: "not-run", reason: "wrong-password" } });
    const shown = f.press();
    expect(f.run(shown)).toEqual({ started: true });
    await tick();
    expect(f.press().pass).not.toBe(shown.pass);
    expect(f.run(shown)).toMatchObject({ started: false });
    expect(f.asked).toHaveLength(1);
  });

  it("keeps the card and its pass when the order would not fit the link", async () => {
    // Three bytes a character: within the declared length, past the secret frame.
    const f = await filed(step({ command: `echo ${"語".repeat(6_000)}` }));
    const shown = f.press();
    expect(f.run(shown)).toEqual({
      started: false,
      words: "The command is too long to send to Build box with a password. Use Run in Terminal.",
    });
    expect(f.asked).toEqual([]);
    expect(f.press().pass).toBe(shown.pass);
  });

  it("offers no password for a step not marked administrator, and files none for a Windows PC", async () => {
    expect((await filed(step({ administrator: undefined }))).offersPassword()).toBe(false);
    await expect(filed(step({ on: [WINDOWS_PC.id] }))).rejects.toThrow(
      "administrator is for Mac and Linux computers",
    );
  });
});
