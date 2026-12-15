import { deviceRunsWork, isPhone } from "@shared/devices";
import {
  ADMINISTRATOR_STEP_ORDER,
  administratorStepResultSchema,
  PASSWORD_STEP_OP,
  passwordStepPressSchema,
  TERMINAL_HOME_ID,
  TERMINAL_STEP_ORDER,
  terminalStepResultSchema,
} from "@shared/terminalStep";
import { listsChange } from "../connection/contractChanges";
import { ADMINISTRATOR_STEP, TERMINAL_STEP } from "../connection/terminalStepCompatibility";
import { askedInFrontOf } from "../devices/askedInFrontOf";
import type { DevicePairing } from "../devices/pairing";
import type { CrewSupervisor } from "../orchestrator/crewSupervisor";
import type { TypedWake } from "../orchestrator/wakes";
import type { WorkDevices } from "../placed/workDevices";
import { hostPlatform } from "../platform";
import { LocalYesRefusal } from "../policy/localYes";
import type { StandIns } from "../standIns";
import type { TaskService } from "../tasks/taskService";
import { runAsAdministrator } from "./administratorRun";
import { runInTerminal } from "./opener";
import { type TerminalStepComputer, TerminalSteps } from "./terminalSteps";

const homeSystem = () =>
  hostPlatform() === "win32" ? "windows" : hostPlatform() === "darwin" ? "macos" : "linux";

/**
 * Run in Terminal on the home (docs/required-actions.md, "A step that runs
 * in your terminal"): the computers a step may name - the home and each
 * paired computer that runs work, never a phone - the click's gate and
 * start, the home's own opener and the order to a computer that runs work.
 */
export function startTerminalSteps({
  homeName,
  tasks,
  supervisor,
  devices,
  workDevices,
  standIns,
  tell,
}: {
  homeName: () => string;
  tasks: TaskService;
  supervisor: Pick<CrewSupervisor, "cards" | "hostOps">;
  devices: Pick<DevicePairing, "list">;
  workDevices: Pick<WorkDevices, "ask" | "version">;
  standIns: Pick<StandIns, "terminalOpener" | "sudo">;
  tell: (wake: TypedWake) => void;
}): TerminalSteps {
  const computers = (): TerminalStepComputer[] => [
    {
      id: TERMINAL_HOME_ID,
      name: homeName(),
      opens: true,
      system: homeSystem(),
      administers: homeSystem() !== "windows",
      windows: homeSystem() === "windows",
    },
    ...devices
      .list()
      .filter((device) => deviceRunsWork(device.kind) && !isPhone(device))
      .map((device) => {
        const changes = workDevices.version(device.id)?.changes;
        const unix = device.system === "macos" || device.system === "linux";
        return {
          id: device.id,
          name: device.name,
          system: device.system,
          opens: listsChange(changes, TERMINAL_STEP),
          administers: unix && listsChange(changes, ADMINISTRATOR_STEP),
          windows: device.system === "windows",
        };
      }),
  ];
  tasks.delivery.terminalComputers.set(computers);
  const steps = new TerminalSteps({
    task: (id) => {
      const record = tasks.get(id);
      return record
        ? { key: record.key, status: record.status, action: record.delivery?.captainAction }
        : undefined;
    },
    ready: (id) => tasks.delivery.captainActionReady(id),
    // The step's card can be up again while the run is out (Show the card, or a sweep
    // once a wait set and cleared during the run), so the run that completes the step
    // takes it down, as a device's version that completes one does.
    complete: (id, generation, ran) => {
      if (!tasks.delivery.completeCaptainAction(id, generation, "ran", ran)) return false;
      supervisor.cards.retireTaskCards(id, "answered");
      return true;
    },
    opened: (id, run) =>
      run
        ? tasks.delivery.deferCaptainAction(id, { state: "deferred", opened: run })
        : tasks.delivery.dropTerminalRun(id),
    passwordPress: (cardId) => {
      const arg = supervisor.cards
        .get(cardId)
        ?.actions.find(
          (entry) => entry.effect?.kind === "host" && entry.effect.op === PASSWORD_STEP_OP,
        )?.effect;
      if (arg?.kind !== "host") return undefined;
      return passwordStepPressSchema.safeParse(JSON.parse(arg.arg ?? "null")).data;
    },
    takeDown: (id) => supervisor.cards.retireTaskCards(id, "answered"),
    administer: async (computerId, run, password) => {
      if (computerId === TERMINAL_HOME_ID)
        return runAsAdministrator(run, Buffer.from(password, "utf8"), {
          ...(standIns.sudo ? { sudo: standIns.sudo } : {}),
        });
      // Sent once and never replayed, its frame made only as it goes (`secret`).
      try {
        return administratorStepResultSchema.parse(
          await workDevices.ask(computerId, ADMINISTRATOR_STEP_ORDER, [{ ...run, password }], {
            secret: true,
          }),
        );
      } catch (error) {
        // That computer's own policy waits for a yes there: nothing ran, and its words say so.
        if (error instanceof LocalYesRefusal)
          return { status: "not-run", reason: "local-yes", said: error.message.slice(0, 400) };
        throw error;
      }
    },
    offerAgain: (id) => {
      supervisor.cards.presentRequiredAction(id);
    },
    say: (cardId, text) => {
      supervisor.cards.addMessage(cardId, "host", text);
    },
    computers,
    inFrontOf: (id) => askedInFrontOf(id === TERMINAL_HOME_ID ? null : id, () => devices.list()),
    open: async (computerId, run) => {
      if (computerId === TERMINAL_HOME_ID)
        return runInTerminal(run, {
          platform: hostPlatform(),
          ...(standIns.terminalOpener ? { standIn: standIns.terminalOpener } : {}),
        });
      return terminalStepResultSchema.parse(
        await workDevices.ask(computerId, TERMINAL_STEP_ORDER, [run]),
      );
    },
    tell,
  });
  supervisor.hostOps.setTerminalSteps(steps);
  for (const task of tasks.listOpen())
    if (task.delivery?.captainAction?.opened) steps.lost(task.id);
  return steps;
}
