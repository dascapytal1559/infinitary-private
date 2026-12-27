import { CARD_REPLY_MAX_CHARS } from "@shared/cards";
import { TASK_THREAD_REPLY_ID } from "@shared/taskThread";
import type { TaskService } from "../tasks/taskService";

/**
 * A crewmate's answer to a line the captain typed to it outside a card. No
 * card's thread holds it, so the task's timeline does. Answers undefined when
 * `id` names neither that thread nor the writer's own task.
 */
export function answerTypedLine(
  tasks: Pick<TaskService, "get" | "turns">,
  taskId: string,
  id: string,
  input: {
    text: string;
    putsOff?: unknown;
    settles?: unknown;
    signsOff?: unknown;
    answersMessage?: unknown;
  },
): string | undefined {
  if (id !== TASK_THREAD_REPLY_ID && id !== taskId && id !== tasks.get(taskId)?.key)
    return undefined;
  if (
    input.putsOff !== undefined ||
    input.settles !== undefined ||
    input.signsOff === true ||
    input.answersMessage !== undefined
  ) {
    // i18n-exempt: the crewmate's tool answer, served only to a model
    return "Nothing was written: an answer in your task's thread takes only its words; the rest belong to a card.";
  }
  const text = input.text.trim();
  // i18n-exempt: the crewmate's tool answer, served only to a model
  if (!text) return "Nothing was written: a reply needs some words.";
  if (text.length > CARD_REPLY_MAX_CHARS) {
    // i18n-exempt: the crewmate's tool answer, served only to a model
    return `Nothing was written: a reply is at most ${CARD_REPLY_MAX_CHARS} characters; say it shorter.`;
  }
  tasks.turns.recordThreadReply(taskId, text);
  // i18n-exempt: the crewmate's tool answer, served only to a model
  return "Replied in your task's thread.";
}
