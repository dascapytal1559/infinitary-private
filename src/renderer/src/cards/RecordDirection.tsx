import { formatDateTime } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import type { FrameTheme } from "@shared/plugins/frameDocument";
import type { TaskDirection } from "@shared/taskDirection";
import type { ComponentProps } from "react";
import { afterMergeParts } from "./afterMergeStrip";
import { usePastCard } from "./PastCard";
import { HtmlCardBody } from "./PrototypeBody";
import "./recordHead.css";

/**
 * The task's direction, a row of the shared facts first on Info: the note's
 * title and date over its body, read as any past card and drawn in the card
 * body's own frame. It reads only, so it raises no action.
 */
export function RecordDirection({
  direction,
  theme,
  open,
  onToggle,
  onPicture,
  onRefusedLink,
  onOpenedLink,
}: {
  direction: TaskDirection;
  theme: FrameTheme;
  open: boolean;
  onToggle: (open: boolean) => void;
  onPicture: ComponentProps<typeof HtmlCardBody>["onPicture"];
  onRefusedLink: (href: string) => void;
  onOpenedLink: () => void;
}) {
  const read = usePastCard(direction.cardId);
  const card = read?.state === "ready" ? read.card : null;
  return (
    <div className="row direction" data-record-direction={direction.cardId}>
      <div className="label" data-task-fact-label="">
        {m.recordFactDirection()}
      </div>
      <details
        className="fm-record-fold fm-record-direction"
        open={open}
        onToggle={(event) => {
          const next = event.currentTarget.open;
          if (next !== open) onToggle(next);
        }}
      >
        <summary>
          <span className="title" dir="auto">
            {direction.title}
          </span>
          <span className="date">
            {formatDateTime(direction.at, { day: "numeric", month: "short" })}
          </span>
        </summary>
        {card && (
          <div className="note-body">
            <HtmlCardBody
              linkCardId={card.id}
              body={card.body}
              {...afterMergeParts(card)}
              theme={theme}
              title={card.title}
              declaredActionIds={[]}
              width="regular"
              onAction={async () => {}}
              onPicture={onPicture}
              onRefusedLink={onRefusedLink}
              onOpenedLink={onOpenedLink}
              form={{ fill: () => card.answers, onAnswers: () => {}, readOnly: true }}
            />
          </div>
        )}
        {read?.state === "unreadable" && <p className="unreadable">{m.cardPastUnreadable()}</p>}
      </details>
    </div>
  );
}
