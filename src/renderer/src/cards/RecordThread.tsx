import type { CardMessage } from "@shared/cards";
import type { CrewLive } from "@shared/crewTranscript";
import * as m from "@shared/i18n/messages.generated";
import type { TaskDetail } from "@shared/tasks";
import type { TaskThreadLine, TaskThreadPage } from "@shared/taskThread";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { bringForwardHeld } from "../app/bringForwardHeld";
import { CardTile, dayWords, sameDay } from "../app/ConversationCard";
import "../app/conversation.css";
import { useCommandKeys } from "../app/keyHints";
import { useShellStore } from "../app/store";
import { Button, IconButton, MicroLabel } from "../design";
import { ModelChip } from "../design/core/ModelChip";
import { QueuedNotes } from "./AnnotationControls";
import { collapseIcon, LatestLine, MessageList, ReplyRow } from "./CardThread";
import { crewStateOf } from "./crewmateState";
import { pageQueue } from "./markedPictures";
import { useTaskRead } from "./useTaskRead";
import "./recordThread.css";

type SeenLines = { taskId: string; lines: ReadonlyMap<string, TaskThreadLine> };

/** Another task's lines are never carried over. */
function withLines(seen: SeenLines, taskId: string, more: readonly TaskThreadLine[]) {
  const lines = new Map(seen.taskId === taskId ? seen.lines : []);
  for (const line of more) lines.set(line.key, line);
  return lines;
}

/**
 * A record's thread as loaded: the newest page, kept current, and the older
 * pages read as the reader scrolls up.
 */
function useTaskThread(taskId: string) {
  const { value: newest } = useTaskRead<TaskThreadPage>("tasks.thread", taskId);
  const [seen, setSeen] = useState<SeenLines>(() => ({ taskId, lines: new Map() }));
  const reading = useRef(false);
  const keep = useCallback(
    (more: readonly TaskThreadLine[]) =>
      setSeen((before) => ({ taskId, lines: withLines(before, taskId, more) })),
    [taskId],
  );
  // Every line seen stays: a newer page pushes lines out of its own window, not out of the thread.
  useEffect(() => {
    if (newest) keep(newest.lines);
  }, [newest, keep]);
  const lines = useMemo(
    () =>
      [...withLines(seen, taskId, newest?.lines ?? []).values()].sort(
        (a, b) => a.message.at - b.message.at || (a.key < b.key ? -1 : 1),
      ),
    [seen, taskId, newest],
  );
  const total = Math.max(newest?.total ?? 0, lines.length);
  const more = lines.length < total;
  const first = lines[0];
  const readOlder = useCallback(() => {
    if (!more || !first || reading.current) return;
    reading.current = true;
    void window.infinitary.tasks
      .thread({ taskId, before: { at: first.message.at, id: first.key } })
      .then((page) => keep(page.lines))
      .catch(() => {})
      .finally(() => {
        reading.current = false;
      });
  }, [taskId, more, first, keep]);
  return { lines, total, readOlder: more ? readOlder : undefined };
}

/** Focuses a card still on the stage, or brings a closed one forward, as the record's Cards row does. */
async function openThreadCard(cardId: string, detail: TaskDetail): Promise<void> {
  if (detail.awayCardId === cardId) await bringForwardHeld(cardId);
  else if (detail.cards.some((card) => card.id === cardId && card.state === "open"))
    useShellStore.getState().focusCard(cardId);
  else await window.infinitary.cards.showPast(cardId);
}

/**
 * The thread beside a task's record (docs/task-card-tabs.md, "The thread
 * beside a record"), drawn with a card thread's own parts. Folded, it is
 * one line under the record.
 */
export function RecordThread({
  taskId,
  folded,
  onToggle,
  popovers,
}: {
  taskId: string;
  folded: boolean;
  /** False while the record lies under another view, which may write the same notes. */
  popovers: boolean;
  onToggle: (open: boolean, byKey: boolean) => void;
}) {
  const { value: detail } = useTaskRead<TaskDetail>("tasks.detail", taskId);
  const { value: live } = useTaskRead<CrewLive>("tasks.crewmate.live", taskId);
  const { lines, total, readOlder } = useTaskThread(taskId);
  const key = pageQueue(taskId);
  const state = detail ? crewStateOf(detail, live) : "idle";
  const keys = useCommandKeys("cards.thread");
  const messages = useMemo(() => lines.map((line) => line.message), [lines]);
  const byMessage = useMemo(() => new Map(lines.map((line) => [line.message.id, line])), [lines]);
  const queuedNotes = useShellStore((s) => s.replyNotes[key]?.length ?? 0);
  if (folded)
    return (
      <div data-record-thread-folded="" className="record-thread-folded">
        {messages.length > 0 ? (
          <LatestLine
            cardId={key}
            messages={messages}
            total={total}
            working={state === "working"}
            keyShortcuts={keys["aria-keyshortcuts"]}
            onOpen={(byKey) => onToggle(true, byKey)}
          />
        ) : (
          <Button
            variant="ghost"
            keys={keys.keys}
            data-key-command={keys["data-key-command"]}
            data-thread-cue={key}
            onClick={(event) => onToggle(true, event.detail === 0)}
          >
            {m.cardThreadLabel()}
          </Button>
        )}
      </div>
    );
  const separator = (message: CardMessage, previous: CardMessage | undefined): ReactNode => {
    const card = byMessage.get(message.id)?.card;
    const before = previous && byMessage.get(previous.id)?.card;
    return (
      <>
        {(!previous || !sameDay(previous.at, message.at)) && (
          <div className="conversation-day">
            <span>{dayWords(message.at, Date.now())}</span>
          </div>
        )}
        {card && before?.id !== card.id && detail && (
          <CardTile
            card={{ id: card.id, title: card.title, presentation: card.presentation }}
            onOpen={(cardId) => void openThreadCard(cardId, detail).catch(() => {})}
          />
        )}
      </>
    );
  };
  // Whoever reads what is typed now: a switch still waiting leaves the running
  // model reading, and one under way has already left it.
  const change = detail?.modelSwitch;
  const model = (change?.state === "switching" ? change.to : undefined) ?? detail?.modelLabel;
  // A press of a card's button reads as the conversation words it.
  const shown = messages.map((message) =>
    byMessage.get(message.id)?.choice
      ? { ...message, text: m.shellConversationChose({ label: message.text }) }
      : message,
  );
  return (
    <section data-record-thread="" className="record-thread">
      <div className="record-thread-head">
        <div className="record-thread-name">
          <MicroLabel>{m.cardThreadLabel()}</MicroLabel>
          {model && state !== "closed" && <ModelChip label={model} />}
        </div>
        <IconButton
          label={m.cardThreadCollapse()}
          {...keys}
          size={28}
          data-thread-collapse=""
          onClick={(event) => onToggle(false, event.detail === 0)}
        >
          {collapseIcon}
        </IconButton>
      </div>
      <MessageList
        messages={shown}
        working={state === "working"}
        separator={separator}
        onNearTop={readOlder}
        pending={<QueuedNotes cardId={key} />}
        pendingCount={queuedNotes}
      />
      {detail && state !== "closed" && (
        <ReplyRow cardId={key} inThread placeholder={m.crewmateField()} popovers={popovers} />
      )}
    </section>
  );
}
