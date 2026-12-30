import {
  type CrewLine,
  type CrewLive,
  type CrewTranscript,
  CREWMATE_WORDS as WORDS,
} from "@shared/crewTranscript";
import { browserDriverOf } from "@shared/taskBrowser";
import type { TaskStatusReading } from "@shared/taskPresentation";
import type { TaskDetail } from "@shared/tasks";

/**
 * Where the crewmate stands, as the Crewmate tab's status line reads it
 * (docs/task-card-tabs.md, "The Crewmate tab"): its turn running, the
 * captain holding its browser, a card of its waiting on him, idle, or the
 * task closed - read from the task's typed state, never from words.
 */
export type CrewState = "working" | "paused" | "waiting" | "idle" | "closed";

export function crewStateOf(detail: TaskDetail, live: CrewLive | null): CrewState {
  if (detail.status === "done" || detail.status === "dropped") return "closed";
  if (detail.browser && browserDriverOf(detail, detail.browser) === "captain") return "paused";
  if (detail.activity === "running" || detail.activity === "starting" || live?.since != null) {
    return "working";
  }
  if (detail.waitingCardId || detail.flags.needsYou || detail.captainWait) return "waiting";
  return "idle";
}

/**
 * The status line's task mark and words; none on a closed task. The shape is
 * the task's stage, as every mark of it draws; the color is read from the
 * crewmate's state, never from the pill's reading: a card can be up while the
 * turn still runs, and the mark must say what the words beside it say. A
 * paused crewmate's is Idle's grey. Waiting on a card the captain put aside
 * draws no ring, as the pill's does.
 */
export function crewMarkOf(
  state: CrewState,
  { stage, who }: Pick<TaskStatusReading, "stage" | "who">,
): TaskStatusReading | null {
  switch (state) {
    case "working":
      return { mark: "working", word: WORDS.working, reason: "", stage, who: "crew" };
    case "waiting":
      return {
        mark: "waiting",
        word: WORDS.waiting,
        reason: "",
        stage,
        who: who === "aside" ? "aside" : "you",
      };
    case "paused":
      return { mark: "idle", word: WORDS.paused, reason: "", stage, who: "rest" };
    case "idle":
      return { mark: "idle", word: WORDS.idle, reason: "", stage, who: "rest" };
    case "closed":
      return null;
  }
}

/**
 * What the crewmate is writing now that its session does not show yet:
 * nothing once the transcript's newest words already hold it, so the same
 * words never read twice while the session catches up.
 */
export function liveWords(transcript: CrewTranscript | null, live: CrewLive | null): string {
  const text = live?.text.trim() ?? "";
  if (!text) return "";
  const last = transcript?.lines.findLast((line) => line.kind === "said");
  return last && last.kind === "said" && last.text.includes(text) ? "" : text;
}

/** The marks of the words `liveWords` answers, which leave out the space the home's text opens with. */
export function liveHidden(live: CrewLive | null): CrewLive["hidden"] {
  const lead = live ? live.text.length - live.text.trimStart().length : 0;
  return live?.hidden?.map((mark) => ({
    ...mark,
    start: mark.start - lead,
    end: mark.end - lead,
  }));
}

/**
 * Whether a call that has not answered is running now: while the turn
 * runs, a call after the last line the crewmate was sent; otherwise it
 * never answered.
 */
export function runningCalls(lines: readonly CrewLine[], working: boolean): Set<string> {
  const running = new Set<string>();
  if (!working) return running;
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index];
    if (!line) continue;
    if (line.kind === "sent" && !line.queued) break;
    if (line.kind === "tool" && line.result === null) running.add(line.id);
  }
  return running;
}

/** The card a card block names on the task's record: by its id, else the newest with its title. */
export function cardOfBlock(
  detail: Pick<TaskDetail, "id" | "cards">,
  block: Extract<CrewLine, { kind: "card" }>,
): TaskDetail["cards"][number] | undefined {
  if (block.cardId) {
    // As the card layer names a crewmate's card from the id it gave (`CardService`).
    const own = `card-${detail.id}-`;
    const id = block.cardId.startsWith(own) ? block.cardId : `${own}${block.cardId}`;
    const named = detail.cards.find((card) => card.id === id);
    if (named) return named;
  }
  return detail.cards.find((card) => card.title === block.title);
}
