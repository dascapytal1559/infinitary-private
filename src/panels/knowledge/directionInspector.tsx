import type { PanelKnowledgeDirectionRead } from "@infinitary/contracts";
import { Button, focusWithRing } from "@infinitary/ui";
import type { BrowserEditor } from "./browserSlots";
import { AskButton, Block, Words } from "./inspector";
import { Pager } from "./lists";
import { Markdown } from "./markdown";
import * as m from "./messages.generated";
import type { Section } from "./place";
import {
  directionHeard,
  directionOrigin,
  directionScopeName,
  directionTitle,
  OP_WORDS,
  whenOf,
} from "./words";

/** A rule's text node, with its task keys linked as everywhere else in the inspector. */
const say = (text: string) => <Words text={text} />;

/** The captain's verbatim words behind a revision, set apart from the rule. */
function Said({ words }: { words: string | undefined }) {
  if (!words) return null;
  return (
    <blockquote className="fm-kb-words" data-knowledge-direction-words="">
      <span>{m.knowledgePanelWords()}</span>
      <Words text={words} />
    </blockquote>
  );
}

export function DirectionInspector({
  read,
  section,
  onSection,
  onPage,
  onBack,
  onAsk,
  actions,
}: {
  read: PanelKnowledgeDirectionRead | null;
  section: Section;
  onSection: (section: Section) => void;
  onPage: (page: number) => void;
  onBack: (() => void) | null;
  onAsk: (() => void) | null;
  /** Settings → Knowledge's Edit and Retire, under the chips. */
  actions?: BrowserEditor["actions"];
}) {
  const tab = section === "history" ? "history" : "overview";
  const back = onBack ? (
    <div className="fm-kb-back">
      <Button variant="secondary" size="sm" data-knowledge-back="" onClick={onBack}>
        {m.knowledgePanelBack()}
      </Button>
    </div>
  ) : null;
  if (read?.state !== "ready")
    return (
      <div className="fm-kb-inspector-inner">
        {back}
        <p className="fm-kb-quiet">
          {!read
            ? m.knowledgePanelReading()
            : read.state === "unavailable"
              ? read.reason
              : m.knowledgePanelRecordUnavailable()}
        </p>
      </div>
    );
  const note = read.direction;
  return (
    <div
      className="fm-kb-inspector-inner"
      data-knowledge-inspector={note.id}
      data-knowledge-direction=""
    >
      {back}
      <div className="fm-kb-eyebrow">
        {m.knowledgePanelDirectionEyebrow({ revision: String(note.revision) })}
      </div>
      <h3
        className="fm-kb-heading"
        data-knowledge-heading=""
        data-knowledge-untitled={note.title ? undefined : ""}
      >
        <Words text={directionTitle(note)} />
      </h3>
      <div className="fm-kb-chips">
        <span className="fm-kb-chip">{directionScopeName(note)}</span>
        <span className="fm-kb-chip">
          {note.heard ? m.knowledgePanelHeardChip() : m.knowledgePanelNotHeardChip()}
        </span>
        <span className="fm-kb-chip">
          {note.retired
            ? m.knowledgePanelRetired()
            : note.authority === "instruction"
              ? m.knowledgePanelInstruction()
              : m.knowledgePanelAdvice()}
        </span>
      </div>
      {actions?.(note)}
      <div
        className="fm-kb-sections"
        role="tablist"
        aria-label={m.knowledgePanelInspectorSections()}
      >
        {(["overview", "history"] as const).map((name) => (
          <button
            type="button"
            key={name}
            role="tab"
            aria-selected={tab === name}
            tabIndex={tab === name ? 0 : -1}
            data-knowledge-section={name}
            onClick={() => onSection(name)}
            onKeyDown={(event) => {
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
              event.preventDefault();
              const next = tab === "overview" ? "history" : "overview";
              onSection(next);
              const button = event.currentTarget.parentElement?.querySelector<HTMLElement>(
                `[data-knowledge-section="${next}"]`,
              );
              if (button) focusWithRing(button);
            }}
          >
            {name === "overview"
              ? m.knowledgePanelSectionOverview()
              : m.knowledgePanelSectionHistory()}
          </button>
        ))}
      </div>
      <div className="fm-kb-section" role="tabpanel" data-knowledge-section-body={tab}>
        {tab === "overview" ? (
          <>
            <div data-knowledge-rule-body="">
              <Markdown source={note.text} say={say} />
            </div>
            <Said words={note.words} />
            {note.model ? (
              <Block title={m.knowledgePanelModel()}>
                <p className="fm-kb-count" data-knowledge-model="">
                  {note.model}
                </p>
              </Block>
            ) : null}
            <details className="fm-kb-details">
              <summary>{m.knowledgePanelDetails()}</summary>
              <Block title={m.knowledgePanelAppliesTo()}>
                <p>{directionScopeName(note)}</p>
                <p className="fm-kb-count">{note.scope}</p>
              </Block>
              <Block title={m.knowledgePanelRecordedOrigin()}>
                <p>{directionOrigin(note.origin)}</p>
                <p className="fm-kb-count">{note.origin}</p>
              </Block>
              <Block title={m.knowledgePanelHeardTitle()}>
                <p data-knowledge-direction-heard={note.heard?.from ?? "none"}>
                  {directionHeard(note.heard)}
                </p>
              </Block>
              {note.until ? (
                <Block title={m.knowledgePanelKeptUntil()}>
                  <p>
                    <Words text={m.knowledgePanelUntilDone({ task: note.until.key })} />
                  </p>
                </Block>
              ) : null}
              <p className="fm-kb-note">{m.knowledgePanelDirectionNote()}</p>
              <p className="fm-kb-count">
                {m.knowledgePanelDirectionDates({
                  created: whenOf(note.createdAt),
                  updated: whenOf(note.updatedAt),
                })}
              </p>
            </details>
            <p className="fm-kb-count">{`d:${note.id}`}</p>
          </>
        ) : (
          <>
            <p className="fm-kb-note">{m.knowledgePanelDirectionHistoryNote()}</p>
            <Pager
              page={note.page}
              shown={note.history.length}
              total={note.total}
              onPage={onPage}
              where="head"
            />
            {note.history.map((revision) => (
              <div
                className="fm-kb-source"
                key={revision.revision}
                data-knowledge-direction-revision={revision.revision}
              >
                <div className="fm-kb-check-head">
                  {m.knowledgePanelDirectionRevisionHead({
                    revision: String(revision.revision),
                    op: OP_WORDS[revision.op],
                    when: whenOf(revision.at),
                  })}
                </div>
                {revision.title ? (
                  <p className="fm-kb-revision-title">
                    <Words text={revision.title} />
                  </p>
                ) : null}
                <Markdown
                  source={revision.text ?? m.knowledgePanelDirectionRetiredRevision()}
                  say={say}
                />
                <Said words={revision.words} />
                {revision.model ? <p className="fm-kb-count">{revision.model}</p> : null}
                <p>{directionOrigin(revision.origin)}</p>
                <p data-knowledge-direction-heard={revision.heard?.from ?? "none"}>
                  {directionHeard(revision.heard)}
                </p>
                <p className="fm-kb-note">
                  <Words text={revision.evidence} />
                </p>
              </div>
            ))}
            <Pager
              page={note.page}
              shown={note.history.length}
              total={note.total}
              onPage={onPage}
              where="foot"
            />
          </>
        )}
      </div>
      <AskButton onAsk={onAsk} />
    </div>
  );
}
