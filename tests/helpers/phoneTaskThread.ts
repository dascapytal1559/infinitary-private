import type { Core } from "@core/index";

/** More lines than one page of a task's thread holds, so the oldest is read only as the phone scrolls up. The task's
 *  cards are withdrawn first, since a row with a waiting card opens the card and not the record. */
export async function fillPhoneTaskThread(core: Core): Promise<{ ok: true }> {
  for (const card of await core.dispatch("inf:cards:list", []))
    if (card.taskId === "phone-work")
      core.services.supervisor.closeCard(
        card.id,
        card.author === "crewmate"
          ? { kind: "crewmate", taskId: card.taskId }
          : { kind: "firstmate" },
        "Thread fixture",
      );
  // A card the phone saw stays ended on the stage until it is closed there too.
  for (const card of await core.dispatch("inf:cards:list", []))
    if (card.taskId === "phone-work" && card.ended)
      await core.dispatch("inf:cards:close", [card.id]);
  // A goal this long makes Info scroll on an iPad too, so a lost reading place shows.
  const goal = Array.from({ length: 40 }, (_, light) => `Count harbour light ${light + 1}.`).join(
    "\n",
  );
  core.services.tasks.updateFields("phone-work", { goal }, "host");
  // A taken task refuses a named model, so the record's model moves as a served one does.
  core.services.tasks.starts.recordServedModel("phone-work", {
    provider: "anthropic",
    id: "claude-opus-5-5",
  });
  for (let reading = 1; reading <= 40; reading += 1)
    core.services.tasks.turns.recordThreadReply("phone-work", `Harbour reading ${reading} of 40`);
  return { ok: true };
}

/** Moves the task to a model whose name is longer than a phone is wide. */
export async function changePhoneThreadModel(core: Core): Promise<{ ok: true }> {
  core.services.tasks.starts.recordServedModel("phone-work", {
    provider: "openrouter",
    id: "meta-llama/llama-4-maverick-17b-128e-instruct-turbo-preview-with-extended-context-window",
  });
  return { ok: true };
}

export async function closePhoneThreadTask(core: Core): Promise<{ ok: true }> {
  core.services.tasks.close("phone-work", { status: "done", reason: "finished", actor: "host" });
  return { ok: true };
}
