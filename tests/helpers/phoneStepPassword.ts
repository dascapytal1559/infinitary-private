import type { Core } from "@core/index";
import { seedTask } from "@core/tasks/seedTask";
import { standInSudo } from "./standInSudo";

/**
 * The phone test home's administrator step (INF-197's approved plan; docs/required-actions.md,
 * "Run with password"): a step on this computer that the phone draws with a masked field, run by
 * a stand-in sudo that accepts one invented password, so a journey types only a wrong one.
 */
const TITLE = "Finish setting up Xcode";
const PASSWORD = "invented-phone-admin-password";
const WRONG = "invented-wrong-password";

/**
 * Runs `start` with the stand-in sudo the home's run asks, then puts the variable back: the core reads it once at
 * boot, and a test worker's later homes must not inherit it.
 */
export async function withPhoneStepSudo<T>(start: () => Promise<T>): Promise<T> {
  const prior = process.env.INFINITARY_STEP_SUDO;
  process.env.INFINITARY_STEP_SUDO = standInSudo("asks", PASSWORD).program;
  try {
    return await start();
  } finally {
    if (prior === undefined) delete process.env.INFINITARY_STEP_SUDO;
    else process.env.INFINITARY_STEP_SUDO = prior;
  }
}

const steps = new WeakMap<Core, string>();

/** Files the step and raises its card, or draws a shown one again with a new pass. */
export function phoneStepPassword(core: Core, again: boolean) {
  const cards = core.services.supervisor.cards;
  if (again) {
    // Drawing a shown step again changes nothing, so it comes down and goes up in one turn, as after a refused run.
    cards.retireTaskCards(steps.get(core) ?? "", "answered");
    cards.presentRequiredAction(steps.get(core) ?? "");
    return { title: TITLE };
  }
  const tasks = core.services.tasks;
  const source = seedTask(tasks, {
    id: "phone-step-source",
    title: "Build the phone app",
    status: "completed",
  });
  tasks.delivery.declareRequiredActions(
    source.id,
    {
      cardId: "card-phone-step",
      offerId: "offer-phone-step",
      actions: [
        {
          id: "first-launch",
          target: "this Mac",
          title: TITLE,
          consequence: "Until then nothing builds there.",
          whyOnlyYou: "It needs your administrator password",
          instructions: ["Run the command."],
          criterion: "The command exits with status 0.",
          prerequisites: [],
          completion: { kind: "terminal" },
          terminal: { command: "printf 'set up\\n'", on: ["this-mac"], administrator: true },
        },
      ],
    },
    true,
  );
  const row = tasks.listOpen().find((record) => record.delivery?.captainAction);
  if (!row) throw new Error("The administrator step filed no row");
  steps.set(core, row.id);
  if (!cards.presentRequiredAction(row.id))
    throw new Error("The administrator step raised no card");
  return { title: TITLE, wrong: WRONG };
}
