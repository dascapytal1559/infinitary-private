import { z } from "zod";
import { cardMessageSchema } from "./cards";
import {
  CONVERSATION_PAGE_MAX,
  conversationCardSchema,
  conversationCursorSchema,
} from "./conversation";

/**
 * The thread beside a task's record (docs/task-card-tabs.md, "The thread
 * beside a record"): what the captain and the crewmate said about one task,
 * in the card thread's own lines, newest first.
 */

/** The id a crewmate's reply names in place of a card to answer a line typed to it outside one. */
export const TASK_THREAD_REPLY_ID = "task";

export const taskThreadRequestSchema = z.object({
  taskId: z.string().min(1).max(64),
  before: conversationCursorSchema.optional(),
  limit: z.number().int().min(1).max(CONVERSATION_PAGE_MAX).optional(),
});
export type TaskThreadRequest = z.infer<typeof taskThreadRequestSchema>;

export const taskThreadLineSchema = z.object({
  /** Unique and ordered with `message.at`: the page cursor names it. */
  key: z.string(),
  message: cardMessageSchema,
  /** The card the words were said under, or whose button was pressed. */
  card: conversationCardSchema.optional(),
  /** A press of a card's own button: `message.text` is the button's words. */
  choice: z.literal(true).optional(),
});
export type TaskThreadLine = z.infer<typeof taskThreadLineSchema>;

export const taskThreadPageSchema = z.object({
  lines: z.array(taskThreadLineSchema),
  more: z.boolean(),
  /** Every line of the thread, loaded or not. */
  total: z.number().int(),
});
export type TaskThreadPage = z.infer<typeof taskThreadPageSchema>;

/** The window's `tasks` methods that read the thread. */
export type TaskThreadApi = {
  /** One page of the thread beside a record, newest first; `before` reads older lines. */
  thread: (request: TaskThreadRequest) => Promise<TaskThreadPage>;
};
