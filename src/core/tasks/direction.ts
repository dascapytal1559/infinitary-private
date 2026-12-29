import type { TaskDirection } from "@shared/taskDirection";
import { ElementType, parseDocument } from "htmlparser2";
import type { CardStore } from "../storage/cardStore";

/** A node of htmlparser2's tree, as far as the walk reads it. */
type Node = { type: string; name?: string; attribs?: Record<string, string>; children?: Node[] };

const CONTROLS = new Set(["button", "input", "select", "textarea", "form", "script"]);

// i18n-exempt: answers served to the crewmate's model, never shown to a person
const SERVED = {
  passes:
    "A direction is this task's own note, closed by the captain's Got it, with no button, form control or script.",
  handler: (name: string) => `the ${name} attribute`,
  address: "a javascript: address",
  notClosed: (id: string) => `${id} is no closed card.`,
  otherTask: (id: string) => `${id} belongs to another task.`,
  decision: (id: string) => `${id} is a decision, not a note.`,
  notRead: (id: string) => `${id} was not closed by Got it.`,
  control: (id: string, control: string) => `${id} holds ${control}.`,
  refusal: (why: string, passes: string) => `Nothing was noted: ${why} ${passes}`,
};

/** The first control, form, script or script-running attribute in a body, as written. */
function firstControl(body: string): string | undefined {
  const walk = (nodes: readonly Node[]): string | undefined => {
    for (const node of nodes) {
      const tag =
        node.type === ElementType.Tag ||
        node.type === ElementType.Script ||
        node.type === ElementType.Style;
      if (tag && node.name) {
        if (CONTROLS.has(node.name)) return `<${node.name}>`;
        for (const [name, value] of Object.entries(node.attribs ?? {})) {
          if (name.startsWith("on")) return SERVED.handler(name);
          if (/^\s*javascript:/i.test(value)) return SERVED.address;
        }
      }
      const inside = walk(node.children ?? []);
      if (inside) return inside;
    }
    return undefined;
  };
  return walk(parseDocument(body).children as unknown as Node[]);
}

/**
 * The note `cardId` as `taskId`'s direction, or why it cannot be one, in
 * words that say what passes. The write and every read of the record ask
 * here, so a note reopened or rewritten since draws nothing.
 */
export function directionNote(
  cards: Pick<CardStore, "past" | "ending">,
  taskId: string,
  cardId: string,
): { direction: TaskDirection } | { refusal: string } {
  const card = cards.past(cardId);
  const ending = cards.ending(cardId);
  const refused = (why: string) => ({ refusal: SERVED.refusal(why, SERVED.passes) });
  if (!card) return refused(SERVED.notClosed(cardId));
  if (card.taskId !== taskId) return refused(SERVED.otherTask(cardId));
  if (card.actions.length > 0) return refused(SERVED.decision(cardId));
  if (ending?.how !== "note-read" || ending.by !== "captain")
    return refused(SERVED.notRead(cardId));
  const control = firstControl(card.body);
  if (control) return refused(SERVED.control(cardId, control));
  return { direction: { cardId, title: card.title, at: card.ending.at } };
}
