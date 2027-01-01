import type { AttachedFile } from "@shared/attachments";
import { markNumbers, placeKey, queuedNotesWords, sendNotesLabel } from "@shared/cardNotes";
import {
  CARD_REPLY_MAX_CHARS,
  type Card,
  type CardAnswer,
  type CardMessage,
  type CardMessageWho,
} from "@shared/cards";
import {
  COMPOSER_NOTICE_WORDS,
  composeTurnText,
  limitBand,
  type PastedText,
} from "@shared/composer";
import { endedLineWords } from "@shared/endedCard";
import { FACT_GAP } from "@shared/factGap";
import { formatTime } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { wordedLine } from "@shared/i18n/said";
import { hasNotTypingKeys } from "@shared/keyboard";
import { questionSendKeyLabel } from "@shared/questionSend";
import { hostLineWords, isRevisedLine, threadEntries } from "@shared/threadLines";
import type { ThreadWaitCard } from "@shared/threadWait";
import { CAPTAIN_COMMAND, THROUGH_THE_VOICE } from "@shared/through";
import {
  type CSSProperties,
  Fragment,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ComposerNoticeView } from "../app/ComposerNotice";
import { useDictationField } from "../app/dictationField";
import { useCommandKeys } from "../app/keyHints";
import { pressInputOf } from "../app/pressInput";
import type { ThreadLine } from "../app/pressLedger";
import { useShellStore } from "../app/store";
import { useTypingMark } from "../app/typingMarkState";
import { VoiceNotice } from "../app/VoiceNotice";
import { replyDestination } from "../attachments/destinations";
import { useFileIntake } from "../attachments/useFileIntake";
import { prefersReducedMotion } from "../character/reducedMotion";
import { Button, focusWithRing, IconButton, type ImageAttachment, MicroLabel } from "../design";
import { CardSizeContext } from "../design/cards/CardSize";
import { ComposerCount, ComposerCountAnnouncer, ComposerField } from "../design/core/ComposerField";
import { isComposing } from "../design/core/composing";
import { thisDesktop } from "../design/core/desktop";
import {
  AddFilesButton,
  FilesStatus,
  PendingFileChips,
  useFileDrop,
} from "../design/core/FileControls";
import { installedBindings } from "../design/core/installedKeys";
import { TypingMark } from "../design/core/TypingMark";
import { AttachedFileChip, DictationMark, PastedTextChip } from "../design/voice/VoiceInput";
import { isCardOverlayPage } from "../overlay/overlayPage";
import { AnnotationPopovers, NO_NOTES, NoteAnchor, QueuedNotes } from "./AnnotationControls";
import { FOLLOW_SLACK_PX } from "./CrewmateView";
import { LinkedText } from "./LinkedText";
import { ThreadMeasure, useOpenedInView } from "./openedInView";
import type { CollectAnswers } from "./PrototypeBody";
import { useAsking } from "./questionSend";
import { ReplyPictureChips } from "./ReplyPictureChips";
import { RevisionLine, WaitingAuthor } from "./RevisionNavigation";
import { useMessageEntrance, useWorkingEntrance } from "./SurfaceReveal";
import {
  contributorWords,
  messageCountWords,
  settingsCountWords,
  THREAD_WHO_LABELS,
  threadCountWords,
  threadCueLabel,
  threadJumpLabel,
  threadJumpWords,
} from "./threadWords";
import { useReplyDoing } from "./useReplyDoing";
import { useThreadRead } from "./useSeenReport";
import { type ThreadWaitLine, useThreadWait } from "./useThreadWait";
import "./cardThread.css";
import { SentRows } from "./SentRows";

/** Shared empty list so the reply-image selector is referentially stable. */
const NO_REPLY_PASTES: PastedText[] = [];
const NO_REPLY_FILES: AttachedFile[] = [];
const NO_REPLY_IMAGES: ImageAttachment[] = [];

/**
 * A card's thread: the host chrome between the captain and the card's
 * author (cards-as-threads phase 1; the design skill's
 * `components/cards/CardThread.prompt.md` owns every rule here). The card's
 * body frame is untouched - a thread is never the author's HTML.
 *
 * Two shapes, and the same one field in both: above the card's choices,
 * with Chat at the right edge of their row, while the card has no thread
 * open (INF-924), and at the foot of the column beside the card once the
 * first message is sent, with its own Chat. A thread the captain collapses
 * goes back into the card: the field returns above the choices with the
 * thread's latest line above it (FI3-1130).
 */

const WHO: Record<CardMessageWho, { label: string; color: string }> = {
  captain: {
    get label() {
      return THREAD_WHO_LABELS.captain;
    },
    color: "var(--captain)",
  },
  crewmate: {
    get label() {
      return THREAD_WHO_LABELS.crewmate;
    },
    color: "var(--accent)",
  },
  firstmate: {
    get label() {
      return THREAD_WHO_LABELS.firstmate;
    },
    color: "var(--accent)",
  },
  // The host is not a party to the conversation: no accent, the whole row quiet.
  host: {
    get label() {
      return THREAD_WHO_LABELS.host;
    },
    color: "var(--fg-3)",
  },
};

/**
 * A thread row's two columns. The who column is as wide as the longest who
 * in the window's language, at least 34px, and the same on every row so the
 * words line up: "tripulante" in Spanish is ten mono characters, twice the
 * 34px English fits.
 */
const ROW_COLUMNS = "minmax(34px, max-content) minmax(0,1fr)";

/**
 * A row's who, carrying every who of the language in a hidden `::after`
 * (`cardThread.css`) that sizes its column. Generated content stays out of
 * the row's text, so a find, a copy or a read of the row sees one who.
 */
function WhoCell({ who, color }: { who: CardMessageWho; color: string }) {
  return (
    <span
      data-thread-who=""
      data-thread-who-sizes={Object.values(WHO)
        .map((each) => each.label)
        .join("\n")}
      style={{ fontFamily: "var(--font-ui)", fontSize: "var(--text-sm)", color, paddingTop: 1 }}
    >
      {WHO[who].label}
    </span>
  );
}

function timeOf(at: number): string {
  return formatTime(at, { hour: "2-digit", minute: "2-digit" });
}

/**
 * A line's time trails its words inside their span, so it wraps with them; it takes no
 * selection, so words copied from the line never end glued to its time (#494).
 */
const TIME_STYLE = {
  fontFamily: "var(--font-mono)",
  fontSize: "var(--text-xs)",
  marginInlineStart: 6,
  whiteSpace: "nowrap",
  userSelect: "none",
} as const;

/** Chat's speech bubble (Lucide's message-square). */
const chatIcon = (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.5}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    style={{ flexShrink: 0 }}
  >
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
  </svg>
);

/**
 * The key the Send arrow shows: Enter in the field sends the same reply, and while
 * focus rests on one of the body's questions, the send key there does
 * (docs/keyboard.md, "Moving between a card's questions").
 */
const CHAT_KEY = "⏎";

type Caret = Pick<HTMLTextAreaElement, "selectionStart" | "selectionEnd" | "selectionDirection">;

/**
 * The card's field had the focus when it left one place for the other (the
 * card's foot, or the thread column beside it): the field that takes its
 * place takes the focus and its caret too, as one field that never moved
 * would keep them. A new field starts its caret before the first word.
 */
const focusCarried = new Map<string, Caret>();

/**
 * Chat opened a card's thread (`ChatButton`'s `onOpen`): its field takes the
 * caret once it is drawn beside the card, a render after the press.
 */
const focusOpened = new Set<string>();

/**
 * Chat on a card with no field of its own (masked fields, `EntryView.chatFirst`):
 * it opens the thread beside the card, whose field takes the caret. A card
 * with a field sends from the Send arrow inside it (`ReplyRow`).
 */
export function ChatButton({ cardId, onOpen }: { cardId: string; onOpen: () => void }) {
  return (
    <Button
      variant="ghost"
      data-card-chat={cardId}
      data-card-chat-opens=""
      icon={chatIcon}
      onClick={() => {
        focusOpened.add(cardId);
        onOpen();
      }}
    >
      {m.cardChat()}
    </Button>
  );
}

/** Send inside the reply pill: Lucide's arrow-up. */
const sendIcon = (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="m5 12 7-7 7 7" />
    <path d="M12 19V5" />
  </svg>
);

/**
 * The thread's collapse: a panel whose chevron points left, into the card,
 * because the arrow says where the thread goes (Lucide's panel-right-open
 * glyph, whose name is the reverse of its meaning here).
 */
export const collapseIcon = (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.5}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect width="18" height="18" x="3" y="3" rx="2" />
    <path d="M15 3v18" />
    <path d="m11 15-3-3 3-3" />
  </svg>
);

/** The cue's end: the chevron points right, toward where the thread opens (panel-right-close). */
export const openIcon = (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.5}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect width="18" height="18" x="3" y="3" rx="2" />
    <path d="M15 3v18" />
    <path d="m8 9 3 3-3 3" />
  </svg>
);

/** A press made by a key: a button's click from Enter or Space counts no clicks. */
const byKey = (event: MouseEvent) => event.detail === 0;

/** Puts the caret in the shown card's reply field, which carries it along when it moves (`focusCarried`). */
export function focusReplyField(stage: HTMLElement | null, cardId: string): void {
  stage
    ?.querySelector<HTMLElement>(
      `:scope > [data-stage-entry="shown"] [data-card-reply="${CSS.escape(cardId)}"] textarea`,
    )
    ?.focus({ preventScroll: true });
}

/** The reply field stops growing here inside the card, then scrolls. */
const REPLY_LINE_CAP = 5;

/**
 * The captain's own input under a card, its one field (INF-924): the
 * composer's field (`ComposerField`) at `--text-sm`, with its keys and its
 * count against a reply's limit. Enter, or the Send arrow at the pill's end,
 * sends the words as a reply to the card's author and never resolves
 * anything; a click on any of the card's choices carries them with it
 * instead (`withAnythingElse`). The field keeps the focus through a send.
 */
export function ReplyRow({
  cardId,
  placeholder = m.cardReplyHint(),
  inThread,
  lead,
  collect,
  onScrollCard,
  onOpenThread,
  popovers = true,
}: {
  cardId: string;
  placeholder?: string;
  /** Inside the thread column, at its foot. */
  inThread?: boolean;
  /** What sits between the hairline and the field: a collapsed thread's latest line. */
  lead?: ReactNode;
  collect?: CollectAnswers;
  onScrollCard?: (dir: 1 | -1) => boolean;
  /** Opens the card's thread while it holds nothing (`EntryView.emptyThread`), drawn at the pill's end; `byKey` when a key pressed it. */
  onOpenThread?: ((byKey: boolean) => void) | undefined;
  /** False where another drawing of the same draft writes its notes: a note has one popover. */
  popovers?: boolean;
}) {
  const pastes = useShellStore((s) => s.replyPastes[cardId] ?? NO_REPLY_PASTES);
  const attachPaste = useShellStore((s) => s.attachReplyPaste);
  const removePaste = useShellStore((s) => s.removeReplyPaste);
  const attachedFiles = useShellStore((s) => s.replyFiles[cardId] ?? NO_REPLY_FILES);
  const removeAttachedFile = useShellStore((s) => s.removeReplyFile);
  const draft = useShellStore((s) => s.replyDrafts[cardId] ?? "");
  const images = useShellStore((s) => s.replyImages[cardId] ?? NO_REPLY_IMAGES);
  const sending = useShellStore((s) => s.sendingReplies[cardId] === true);
  const error = useShellStore((s) => s.replyErrors[cardId]);
  const notice = useShellStore((s) => s.replyNotices[cardId]);
  const setReplyDraft = useShellStore((s) => s.setReplyDraft);
  const attachReplyImages = useShellStore((s) => s.attachReplyImages);
  const showReplyNotice = useShellStore((s) => s.showReplyNotice);
  const dismissReplyNotice = useShellStore((s) => s.dismissReplyNotice);
  const removeReplyImage = useShellStore((s) => s.removeReplyImage);
  const sendReply = useShellStore((s) => s.sendReply);
  const [focus, setFocus] = useState(false);
  const replyKeys = useCommandKeys("focus.card-reply");
  const threadKeys = useCommandKeys("cards.thread");
  const asking = useAsking(cardId);
  const maximized = useContext(CardSizeContext)?.maximized === true;
  const typingMark = useTypingMark(maximized && !focus);
  const markId = useId();
  // An empty reply shows its own key instead, as the main message shows its placeholder.
  const showMark = typingMark !== undefined && draft !== "" && !sending;
  const field = useRef<HTMLTextAreaElement | null>(null);
  const replyBox = useRef<HTMLDivElement | null>(null);
  // The dictation key writes here while the field has focus (docs/composer.md, "Voice").
  const dictation = useDictationField(
    field,
    () => useShellStore.getState().replyDrafts[cardId] ?? "",
    (text) => useShellStore.getState().setReplyDraft(cardId, text),
  );
  const destination = useMemo(() => replyDestination(cardId, () => field.current), [cardId]);
  const files = useFileIntake(destination);
  const drop = useFileDrop(files);
  const preparing = (files?.pending.length ?? 0) > 0;
  const send = () => {
    field.current?.focus();
    void sendReply(cardId, collect);
  };
  // The words leave the field as the send starts, but the sent line paints in
  // the thread only once the core answers, a frame or more later: the row
  // keeps the height it was last drawn at until then, or the card drops by
  // the lines the field gave back and grows again (#1055). Read by a resize
  // observer, so typing forces no extra layout; it reads the height last
  // drawn, never one a commit has not painted yet.
  const drawnHeight = useRef(0);
  const sendingNow = useRef(sending);
  const [heldHeight, setHeldHeight] = useState<number>();
  useLayoutEffect(() => {
    sendingNow.current = sending;
    setHeldHeight(sending && drawnHeight.current > 0 ? drawnHeight.current : undefined);
  }, [sending]);
  useEffect(() => {
    const box = replyBox.current;
    if (!box) return;
    const observer = new ResizeObserver(([entry]) => {
      const size = entry?.borderBoxSize[0];
      if (size && !sendingNow.current) drawnHeight.current = size.blockSize;
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const caret = focusCarried.get(cardId);
    focusCarried.delete(cardId);
    if (focusOpened.delete(cardId) || caret) field.current?.focus();
    if (caret)
      field.current?.setSelectionRange(
        caret.selectionStart,
        caret.selectionEnd,
        caret.selectionDirection,
      );
    const own = field.current;
    return () => {
      // Read before the field leaves the page: the one that replies it in
      // the same commit takes the focus; one that never comes forgets it.
      if (!own || document.activeElement !== own) return;
      focusCarried.set(cardId, {
        selectionStart: own.selectionStart,
        selectionEnd: own.selectionEnd,
        selectionDirection: own.selectionDirection,
      });
      queueMicrotask(() => focusCarried.delete(cardId));
    };
  }, [cardId]);
  // What would leave on send, as the task prompt counts it: whitespace
  // alone is nothing, and past the limit nothing leaves.
  const length = composeTurnText(draft, []).length;
  const over = limitBand(length, CARD_REPLY_MAX_CHARS) === "over";
  const notes = useShellStore((s) => s.replyNotes[cardId] ?? NO_NOTES);
  const canSend =
    !sending &&
    !over &&
    !preparing &&
    (length > 0 ||
      images.length > 0 ||
      pastes.length > 0 ||
      attachedFiles.length > 0 ||
      notes.length > 0);
  return (
    <div
      ref={replyBox}
      data-card-reply={cardId}
      data-file-drop={drop.over ? "over" : undefined}
      {...drop.handlers}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 6,
        ...(drop.over ? { boxShadow: "inset 0 0 0 1px var(--accent)" } : {}),
        ...(inThread ? { padding: "10px 12px 14px" } : {}),
        ...(heldHeight !== undefined ? { boxSizing: "border-box", minHeight: heldHeight } : {}),
      }}
    >
      {lead}
      {!inThread && <QueuedNotes cardId={cardId} />}
      {(pastes.length > 0 || attachedFiles.length > 0 || preparing) && (
        <div style={{ display: "flex", gap: "var(--space-2)", overflowX: "auto" }}>
          {pastes.map((paste) => (
            <PastedTextChip
              key={paste.id}
              paste={paste}
              field={field}
              sending={sending}
              onRemove={() => removePaste(cardId, paste.id)}
            />
          ))}
          {attachedFiles.map((file) => (
            <AttachedFileChip
              key={file.id}
              file={file}
              onRemove={() => removeAttachedFile(cardId, file.id)}
            />
          ))}
          {files && <PendingFileChips intake={files} />}
        </div>
      )}
      <ReplyPictureChips
        images={images}
        sending={sending}
        onRemove={(id) => removeReplyImage(cardId, id)}
        box={replyBox}
        field={field}
      />
      <div style={{ display: "flex" }}>
        <div
          className="inf-reply-pill"
          style={{
            position: "relative",
            display: "flex",
            alignItems: "center",
            gap: "var(--space-2)",
            flex: 1,
            minWidth: 0,
            boxSizing: "border-box",
            minHeight: "var(--reply-height)",
            padding: "var(--space-2) var(--space-3)",
            background: "var(--surface-input)",
            border: `1px solid ${focus ? "var(--field-line, var(--line-2))" : "var(--field-line, var(--line-1))"}`,
            borderRadius: "var(--reply-radius)",
            boxShadow: focus ? "var(--focus-ring)" : "none",
            transition:
              "border-color var(--dur-fast) var(--ease-out),box-shadow var(--dur-fast) var(--ease-out)",
          }}
        >
          {replyKeys.keys && draft === "" && !focus && !showMark && (
            // The key that brings focus here, just after the placeholder's words
            // (an invisible copy holds their width); gone once the field has
            // focus or words. It starts where the field's words do: the pill's
            // padding, then the clip's 28px less its pulled-in margin and the
            // gap, then the field's own 2px; it ends before the Send arrow.
            <span
              data-reply-key=""
              aria-hidden="true"
              style={{
                position: "absolute",
                top: "calc(var(--space-2) + 2px)",
                insetInlineStart: files
                  ? "calc(var(--space-3) + 30px)"
                  : "calc(var(--space-3) + 2px)",
                insetInlineEnd: "calc(var(--space-3) + 28px)",
                // Flex items, so the mono key sets no taller line than the field's.
                display: "flex",
                alignItems: "baseline",
                whiteSpace: "nowrap",
                fontFamily: "var(--font-ui)",
                fontSize: "var(--text-sm)",
                lineHeight: "var(--leading-body)",
                color: "var(--fg-3)",
                pointerEvents: "none",
              }}
            >
              <span style={{ visibility: "hidden", overflow: "hidden", minWidth: 0 }}>
                {placeholder}
              </span>
              <span
                style={{
                  flexShrink: 0,
                  marginInlineStart: "var(--space-2)",
                  fontFamily: "var(--font-mono)",
                  direction: "ltr",
                  unicodeBidi: "isolate",
                }}
              >
                {replyKeys.keys}
              </span>
            </span>
          )}
          {files && (
            // Inside the field at its left end, as the main message box holds it;
            // held to the line's height, so the one-line pill never grows.
            <span
              style={{
                display: "flex",
                margin: "calc(-1 * var(--space-1)) 0",
                marginInlineStart: "calc(-1 * var(--space-2))",
              }}
            >
              <AddFilesButton intake={files} size={28} label={m.cardThreadAddFiles()} />
            </span>
          )}
          <ComposerField
            fieldRef={field}
            aria-label={m.cardThreadReplyField()}
            aria-describedby={showMark ? markId : undefined}
            aria-keyshortcuts={replyKeys["aria-keyshortcuts"]}
            messageField="reply"
            onScrollCard={onScrollCard}
            placeholder={placeholder}
            value={draft}
            // Held, not disabled, while the reply sends: a disabled field
            // drops the focus to the page.
            readOnly={sending}
            recording={dictation.recording}
            lineCap={REPLY_LINE_CAP}
            canSend={canSend}
            onSend={send}
            onChange={(event) => setReplyDraft(cardId, event.target.value)}
            onPasteText={(text) => attachPaste(cardId, text)}
            onAttach={(items) => attachReplyImages(cardId, items)}
            onPictureTooBig={() => showReplyNotice(cardId, "picture-too-big")}
            onKeyDown={(event) => {
              // The dictation key goes on to record here, and Escape while
              // this field records abandons it (docs/composer.md, "Voice").
              if (dictation.keyDown(event)) return;
              // Only the opted-in layer, and the card overlay's page, lend an
              // unused Escape to the page's existing chain: the overlay's
              // leaves the field for the card, then sends the overlay away
              // (docs/card-overlay.md). Every other key stays the field's own.
              if (
                event.key === "Escape" &&
                !event.defaultPrevented &&
                !isComposing(event) &&
                (hasNotTypingKeys(installedBindings()) || isCardOverlayPage())
              )
                return;
              event.stopPropagation();
            }}
            onFocus={() => setFocus(true)}
            onBlur={() => setFocus(false)}
            style={{
              flex: 1,
              minInlineSize: 0,
              fontSize: "var(--text-sm)",
              lineHeight: "var(--leading-body)",
              // Its draft stays on screen while it records, dimmed as the main input's is.
              opacity: dictation.recording ? 0.55 : 1,
              transition: "opacity var(--dur-med) var(--ease-out)",
            }}
          />
          {showMark && <TypingMark id={markId} keys={typingMark ?? null} />}
          <span
            style={{
              display: "flex",
              margin: "calc(-1 * var(--space-1)) 0",
              marginInlineEnd: "calc(-1 * var(--space-2))",
            }}
          >
            <IconButton
              size={28}
              data-card-chat={cardId}
              data-lit={canSend ? "" : undefined}
              label={notes.length > 0 ? sendNotesLabel(notes.length) : m.cardChat()}
              keys={asking ? questionSendKeyLabel(thisDesktop().keys) : CHAT_KEY}
              aria-keyshortcuts={
                asking ? (thisDesktop().keys === "mac" ? "Meta+Enter" : "Control+Enter") : "Enter"
              }
              // Off with nothing to send, past a reply's limit, or while one sends.
              off={!canSend}
              style={
                canSend ? { background: "var(--accent-dim)", color: "var(--fg-1)" } : undefined
              }
              onClick={send}
            >
              {sendIcon}
            </IconButton>
          </span>
        </div>
        {onOpenThread && (
          <IconButton
            label={threadCueLabel(messageCountWords(0), false)}
            {...threadKeys}
            size={28}
            data-thread-open=""
            onClick={(event) => onOpenThread(byKey(event))}
            style={{ alignSelf: "center", marginInlineStart: "var(--space-1)" }}
          >
            {openIcon}
          </IconButton>
        )}
      </div>
      <DictationMark
        recording={dictation.recording}
        transcribing={dictation.transcribing}
        onAbandon={() => {
          useShellStore.getState().abandonRecording();
          field.current?.focus();
        }}
        onAccept={() => useShellStore.getState().acceptRecording()}
      />
      {limitBand(length, CARD_REPLY_MAX_CHARS) !== "none" && (
        <div
          data-card-reply-limit=""
          style={{ display: "flex", alignItems: "center", gap: "var(--space-2)" }}
        >
          <span style={{ flex: 1, minWidth: 0, fontSize: "var(--text-xs)", color: "var(--fg-2)" }}>
            {over ? COMPOSER_NOTICE_WORDS["too-long"] : null}
          </span>
          <ComposerCount length={length} max={CARD_REPLY_MAX_CHARS} />
        </div>
      )}
      <ComposerCountAnnouncer length={length} max={CARD_REPLY_MAX_CHARS} />
      <FilesStatus intake={files} />
      {notice && (
        <ComposerNoticeView
          width="100%"
          notice={notice}
          onDismiss={() => dismissReplyNotice(cardId)}
        />
      )}
      <VoiceNotice width="100%" field={dictation.field} />
      {error && (
        <p role="alert" style={{ margin: 0, color: "var(--danger)", fontSize: "var(--text-xs)" }}>
          {error}
        </p>
      )}
      {popovers && <AnnotationPopovers cardId={cardId} collect={collect} />}
    </div>
  );
}

/**
 * The thread column beside the card, inside the pair's single container:
 * its own micro-label head and the message list. The reply row at its foot
 * is the card's one reply field, which the stage keeps mounted whether the
 * thread is open or not (`app/stage/EntrySurface.tsx`), so opening the thread never
 * rebuilds the field or the body beside it. The divider is the column's
 * left border - one hairline, no gap and no second surface, so the pair
 * reads as one object. The head names only the thread: the card beside it
 * already carries the author, the model and the close. Its one control
 * collapses the thread back into the card (FI3-1130), never an ×.
 */
export function CardThread({
  cardId,
  card,
  working,
  onCollapse,
  style,
}: {
  cardId: string;
  /** The card's author and hold, which the waiting line reads (`useThreadWait`). */
  card: ThreadCard;
  working?: boolean;
  /** The head's Collapse thread; `byKey` when a key pressed it. */
  onCollapse?: (byKey: boolean) => void;
  /** Where the column sits in the pair's grid. */
  style?: CSSProperties;
}) {
  const messages = useShellStore((s) => s.threads[cardId]) ?? [];
  const keys = useCommandKeys("cards.thread");
  return (
    <div
      data-card-thread={cardId}
      style={{
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
        minWidth: 0,
        borderInlineStart: "1px solid var(--line-2)",
        ...style,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          // The collapse control's height, so the label stays level with
          // the card's head beside it.
          minHeight: 28,
          padding: "14px 8px 8px 16px",
        }}
      >
        <MicroLabel>{m.cardThreadLabel()}</MicroLabel>
        {onCollapse && (
          <IconButton
            label={m.cardThreadCollapse()}
            {...keys}
            size={28}
            data-thread-collapse=""
            onClick={(event) => onCollapse(byKey(event))}
            style={{ marginInlineStart: "auto" }}
          >
            {collapseIcon}
          </IconButton>
        )}
      </div>
      <LiveMessageList card={card} messages={messages} working={working} />
    </div>
  );
}

/**
 * A collapsed thread's latest line, read live: the thread from the store,
 * the waiting line off the board and the command's keys (`LatestLine`).
 */
export function ThreadCue({
  cardId,
  card,
  working,
  onOpen,
}: {
  cardId: string;
  card: ThreadWaitCard;
  working?: boolean;
  /** Opens the thread; `byKey` when a key pressed the row. */
  onOpen: (byKey: boolean) => void;
}) {
  const messages = useShellStore((s) => s.threads[cardId]) ?? [];
  const notes = useShellStore((s) => s.replyNotes[cardId] ?? NO_NOTES);
  const waiting = useThreadWait(card);
  const doing = useReplyDoing(card, messages, working === true);
  const keys = useCommandKeys("cards.thread");
  if (!messages.length && notes.length)
    return (
      <Button
        variant="ghost"
        keys={keys.keys}
        data-key-command={keys["data-key-command"]}
        onClick={(event) => onOpen(byKey(event))}
      >
        {queuedNotesWords(notes.length)}
      </Button>
    );
  return (
    <LatestLine
      cardId={cardId}
      messages={messages}
      working={working}
      doing={doing}
      waiting={waiting}
      keyShortcuts={keys["aria-keyshortcuts"]}
      onOpen={onOpen}
    />
  );
}

/**
 * A collapsed thread's latest line (FI3-1130, the captain's cue B): one row
 * at the card's foot, between the hairline and the reply field, that opens
 * the thread beside the card again. It says who wrote last and the newest
 * message on one line, or the waiting line's sentence with no who, and how
 * many messages there are, or `working` while the author's turn runs - the
 * same tail the message list ends with, so what the crewmate is doing on
 * the reply stands in for the newest message while it works.
 */
export function LatestLine({
  cardId,
  messages,
  working = false,
  doing,
  waiting,
  keyShortcuts,
  onOpen,
  total,
}: {
  cardId: string;
  messages: readonly ThreadLine[];
  /** How many messages the thread holds, when `messages` is only its newest page. */
  total?: number | undefined;
  working?: boolean;
  /** What the crewmate is doing on the reply while it works (`useReplyDoing`). */
  doing?: string | undefined;
  /** The waiting line; `working` wins while a turn runs. */
  waiting?: ThreadWaitLine;
  /** Every key of the command that does the same, for assistive technology. */
  keyShortcuts?: string | undefined;
  onOpen: (byKey: boolean) => void;
}) {
  const last = messages.at(-1);
  if (!last) return null;
  const waitingText = working ? doing : waiting?.text;
  const who = WHO[last.who];
  const count = messageCountWords(total ?? threadEntries(messages).length);
  return (
    <button
      type="button"
      data-thread-cue={cardId}
      aria-label={threadCueLabel(count, working)}
      aria-keyshortcuts={keyShortcuts}
      onClick={(event) => onOpen(byKey(event))}
    >
      <span data-thread-cue-who="" style={{ color: who.color }}>
        {waitingText === undefined ? who.label : ""}
      </span>
      <span
        data-thread-cue-said=""
        data-quiet={waitingText !== undefined || last.who === "host" ? "" : undefined}
      >
        {waitingText ?? (shownText(last) || carriedOnly(last))}
      </span>
      <span data-thread-cue-state="">{working ? m.cardThreadWorking() : count}</span>
      {openIcon}
    </button>
  );
}

/**
 * The messages with their live tail: `working` while the author's turn
 * runs, else the waiting line read off the board (`useThreadWait`).
 */
export function LiveMessageList({
  card,
  messages,
  working,
}: {
  card: ThreadCard;
  messages: readonly ThreadLine[];
  working?: boolean;
}) {
  const waiting = useThreadWait(card);
  const notes = useShellStore((s) => (card.id ? (s.replyNotes[card.id] ?? NO_NOTES) : NO_NOTES));
  const doing = useReplyDoing(card, messages, working === true);
  useThreadRead(card.id, messages.at(-1)?.id);
  return (
    <WaitingAuthor value={card.ended ? undefined : card.author}>
      <MessageList
        messages={messages}
        pending={card.id ? <QueuedNotes cardId={card.id} /> : undefined}
        pendingCount={notes.length}
        working={working}
        doing={doing}
        waiting={waiting}
        ended={card.ended && card.id ? <EndedLine card={{ ...card, id: card.id }} /> : undefined}
        endedAt={card.ended?.at}
        status={card.offerId ?? card.id ?? ""}
      />
    </WaitingAuthor>
  );
}

/** What a thread reads of its card; an ended card's line needs its id and offer too. */
type ThreadCard = ThreadWaitCard & Partial<Pick<Card, "id" | "ended" | "lifecycleId" | "offerId">>;

/**
 * An ended card's app line (INF-3071): who ended it, its reason and that
 * nothing on it waits, with Close card under it - the same close as the
 * card's own Close. The core saved the line's fact beside its English, so
 * the window words it in its own language; the thread keeps no row.
 */
function EndedLine({ card }: { card: Pick<Card, "id" | "ended" | "lifecycleId" | "offerId"> }) {
  const pressNote = useShellStore((s) => s.pressNote);
  const pending = useShellStore((s) => s.pendingCardActions[card.id] !== undefined);
  if (!card.ended) return null;
  return (
    <div
      data-thread-message="host"
      data-thread-ended=""
      style={{
        display: "grid",
        gridTemplateColumns: ROW_COLUMNS,
        gap: 8,
        fontSize: "var(--text-xs)",
        lineHeight: "var(--leading-body)",
        color: "var(--fg-3)",
      }}
    >
      <WhoCell who="host" color="var(--fg-3)" />
      <div
        style={{
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
          gap: 6,
        }}
      >
        <span style={{ alignSelf: "stretch", overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}>
          {endedLineWords(card.ended)}
          <span style={TIME_STYLE}>{timeOf(card.ended.at)}</span>
        </span>
        <Button
          size="sm"
          variant="secondary"
          data-thread-ended-close=""
          disabled={pending}
          onClick={(event) =>
            void pressNote(card.id, card, pressInputOf(event.nativeEvent, event.currentTarget))
          }
        >
          {m.cardEndedCloseCard()}
        </Button>
      </div>
    </div>
  );
}

/** The list's own top padding, which a message brought to the top keeps above it. */
const LIST_PAD_TOP = 4;

/** How close to its top, in px, the list asks for older messages, ahead of the reader reaching it. */
const TOP_SLACK_PX = 160;

/**
 * The messages, oldest at the top (docs/card-threads.md, "Keeping your
 * place"). The list follows the thread only while the reader is at its
 * foot: a new message, the working row and the waiting line keep the foot
 * in view, except that new messages taller than the list open at their
 * first line. Once the reader scrolls up, nothing but the reader moves it,
 * and the jump down floats over its foot, counting what arrived below.
 * The captain's own reply always takes the list to its foot.
 */
export function MessageList({
  messages: lines,
  pending,
  pendingCount = 0,
  working = false,
  doing,
  waiting,
  ended,
  endedAt,
  status,
  separator,
  onNearTop,
}: {
  messages: readonly ThreadLine[];
  /** What stands before a message, such as a day line: `previous` is the one above it. */
  separator?: (message: CardMessage, previous: CardMessage | undefined) => ReactNode;
  /** The list is at or near its top, where older messages are read. */
  onNearTop?: (() => void) | undefined;
  pending?: ReactNode;
  pendingCount?: number;
  working?: boolean;
  /** What the crewmate is doing on the reply, beside `working` (`useReplyDoing`). */
  doing?: string | undefined;
  /** The waiting line; `working` wins while a turn runs. */
  waiting?: ThreadWaitLine;
  /** An ended card's app line, in place of any wait (INF-3071). */
  ended?: ReactNode;
  /**
   * When the card ended: its line sits among the messages in time, so a
   * line written after it, such as the one naming the work the captain's
   * reply started, reads below it.
   */
  endedAt?: number | undefined;
  /**
   * A live thread's kept status line, named by the card version it holds
   * its height for (`StatusLine`); a past card's thread keeps none.
   */
  status?: string | undefined;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const entries = useMemo(() => threadEntries(lines), [lines]);
  const messages = useMemo(() => entries.map((entry) => entry.message), [entries]);
  const count = messages.length;
  // A reply on its way is drawn last under an id below zero (`drawnThread`), so it has no
  // place among the ids the first mate's computer gave.
  const newest = messages.findLast((message) => !message.sending)?.id ?? 0;
  const sending = messages.filter((message) => message.sending).map((message) => message.id);
  const workingEntrance = useWorkingEntrance();
  const tailRow = working ? (
    <WorkingRow entrance={workingEntrance} doing={doing} />
  ) : (
    !ended &&
    waiting && <WaitingRow key={waiting.text} waiting={waiting} entrance={workingEntrance} />
  );
  const waitingText = working ? undefined : waiting?.text;
  const tail = working ? `working ${doing ?? ""}` : ended ? "ended" : waitingText; // i18n-exempt: not shown (a scroll trigger key)
  const split =
    ended && endedAt !== undefined ? messages.findIndex((message) => message.at > endedAt) : -1;
  const earlier = split < 0 ? entries : entries.slice(0, split);
  const later = split < 0 ? [] : entries.slice(split);
  // Whether the reader is at the foot, as the list last measured it: a
  // message or a tail that grows the list leaves it true until the list
  // follows, so only the reader's own scroll ends following.
  const atFoot = useRef(true);
  // Where the list stood when it last measured, and how far it could scroll
  // then: a scroll that moved it up from there is the reader's own
  // (`scrolled`).
  const measuredTop = useRef(0);
  const measuredRoom = useRef(0);
  const [above, setAbove] = useState(false);
  // The last message the list had when the first came below a reader above its foot. A
  // revision's line is one message with the answer that lands on it a push later, so what
  // came since is read off the list, never added up.
  const [readTo, setReadTo] = useState<number | null>(null);
  const unread =
    readTo === null
      ? []
      : messages.filter((message) => message.id > readTo && message.who !== "captain");
  // The newest message the list has placed, and the replies on their way; it
  // opens at its foot. Older messages read above it are no arrival.
  const placed = useRef({ newest, sending });
  const nearTop = useRef(onNearTop);
  nearTop.current = onNearTop;
  const measure = useCallback(() => {
    const node = listRef.current;
    if (!node) return;
    const foot = node.scrollHeight - node.scrollTop - node.clientHeight <= FOLLOW_SLACK_PX;
    atFoot.current = foot;
    measuredTop.current = node.scrollTop;
    measuredRoom.current = node.scrollHeight - node.clientHeight;
    setAbove(!foot);
    if (foot) setReadTo(null);
    if (node.scrollTop < TOP_SLACK_PX) nearTop.current?.();
  }, []);
  // A scroll that did not move the list up never ends following. The list's
  // own follow fires one, which can arrive after the column settled around
  // the list - the card's choices moving under the reply field as a first
  // reply opens the thread - and before the resize observer follows again:
  // read as it stands, it would put a reader who never scrolled above the
  // foot. A following list goes back to its foot instead; a pixel of
  // rounding is not a scroll. Only a list whose room changed settled: where
  // it did not, any move up is the reader's, and a trackpad's slow scroll
  // moves a pixel at a time, which going back would hold at the foot.
  const scrolled = useCallback(() => {
    const node = listRef.current;
    if (!node) return;
    if (
      atFoot.current &&
      node.scrollHeight - node.clientHeight !== measuredRoom.current &&
      node.scrollTop >= measuredTop.current - 1
    )
      toFoot(node);
    measure();
  }, [measure]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a message or the tail is the trigger; `messages` is read as it stands then.
  useLayoutEffect(() => {
    const node = listRef.current;
    const last = placed.current;
    placed.current = { newest, sending };
    if (!node || (count === 0 && tail === undefined && pendingCount === 0)) return;
    // A reply the list took to its foot as it left is no arrival once the thread holds it.
    const landed = last.sending.some((id) => !sending.includes(id));
    const arrived = messages.filter((message) =>
      message.sending
        ? !last.sending.includes(message.id)
        : message.id > last.newest && !(landed && message.who === "captain"),
    );
    if (arrived.some((message) => message.who === "captain")) {
      // The captain's own reply: the foot, to watch the author take it up.
      toFoot(node);
    } else if (!atFoot.current) {
      // Reading above: the list stays, and the jump down counts the arrivals.
      if (arrived.length > 0) setReadTo((was) => was ?? last.newest);
      return;
    } else {
      // At the foot it follows, but new messages taller than the list open
      // at their first line, so they read down from their start.
      const start = arrived[0] ? topOf(node, arrived[0].id) : undefined;
      if (start !== undefined && node.scrollHeight - start > node.clientHeight)
        node.scrollTop = start;
      else toFoot(node);
    }
    measure();
  }, [count, newest, sending.length, tail, pendingCount, measure]);
  // The list changing size, as the card or the reply field grows, keeps a
  // following foot in view and measures again, so a jump down leaves once
  // the whole thread fits.
  useEffect(() => {
    const node = listRef.current;
    if (!node) return;
    const observer = new ResizeObserver(() => {
      if (atFoot.current) toFoot(node);
      measure();
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [measure]);
  // The jump down: to the first message that came while the reader read
  // above, or to the foot.
  const jump = (event: MouseEvent<HTMLButtonElement>) => {
    const node = listRef.current;
    if (!node) return;
    const top = (unread[0] && topOf(node, unread[0].id)) ?? node.scrollHeight;
    setReadTo(null);
    node.scrollTo({ top, behavior: prefersReducedMotion() ? "auto" : "smooth" });
    // A key that pressed it leaves the keyboard in the list it moved, where
    // the reading keys scroll on, never on a control about to leave; a
    // pointer press draws no ring.
    if (byKey(event) && document.activeElement === event.currentTarget)
      focusWithRing(node, { preventScroll: true });
  };
  const jumpKeys = useCommandKeys("cards.thread-new");
  return (
    <div
      style={{
        position: "relative",
        flex: 1,
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
      }}
    >
      <div
        ref={listRef}
        data-thread-messages=""
        tabIndex={-1}
        onScroll={scrolled}
        style={{
          // The messages' offsets are measured from the list (`topOf`).
          position: "relative",
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          // A scroll bar that takes width (a Mac set to always show them or
          // with a mouse attached, Linux, Windows) comes as the list starts
          // to scroll by a pixel; narrowing the status line would start its
          // height hold again and drop the card, which then fits and loses
          // the bar (#1055). Its room is kept whether or not the list scrolls.
          scrollbarGutter: "stable",
          padding: `${LIST_PAD_TOP}px 16px 10px`,
          display: "flex",
          flexDirection: "column",
          gap: 10,
          outline: "none",
        }}
      >
        <ThreadMeasure.Provider value={measure}>
          {earlier.map(({ message, change }, index) => (
            <Fragment key={message.id}>
              {separator?.(message, messages[index - 1])}
              <Message message={message} change={change} />
            </Fragment>
          ))}
          {ended}
          {later.map(({ message, change }, index) => (
            <Fragment key={message.id}>
              {separator?.(message, messages[earlier.length + index - 1])}
              <Message message={message} change={change} />
            </Fragment>
          ))}
        </ThreadMeasure.Provider>
        {pending}
        {status !== undefined ? <StatusLine version={status}>{tailRow}</StatusLine> : tailRow}
      </div>
      {above && (
        <button
          type="button"
          data-thread-jump={unread.length > 0 ? "unread" : "foot"}
          aria-label={threadJumpLabel(unread.length)}
          aria-keyshortcuts={jumpKeys["aria-keyshortcuts"]}
          data-key-command={jumpKeys["data-key-command"]}
          onClick={jump}
        >
          {threadJumpWords(unread.length)}
          {jumpKeys.keys && <span data-thread-jump-key="">{jumpKeys.keys}</span>}
        </button>
      )}
    </div>
  );
}

/**
 * Takes the list to its foot, writing its scroll only when it stands short
 * of it. A write that moves nothing still cancels a smooth scroll in flight,
 * and with it that scroll's `scrollend`: the jump down's own scroll fires
 * the list's scroll events, and on a busy computer its last frame can come
 * right after the one that brought it within the follow's slack.
 */
function toFoot(list: HTMLElement) {
  if (list.scrollHeight - list.clientHeight - list.scrollTop >= 1)
    list.scrollTop = list.scrollHeight;
}

/**
 * Where a message's top sits in the list's scroll, its padding kept above
 * it; none for one not drawn. Its layout offset, never its drawn box, which
 * the entrance animation still moves and scales as it arrives.
 */
function topOf(list: HTMLElement, id: number): number | undefined {
  const line = list.querySelector<HTMLElement>(`[data-thread-message-id="${id}"]`);
  if (!line) return undefined;
  return Math.max(0, line.offsetTop - LIST_PAD_TOP);
}

/** One line of the thread's small type: the working row's own height. */
const STATUS_LINE = "calc(var(--text-xs) * var(--leading-body))";

/**
 * The live thread's last line, where `working` and the waiting line take
 * turns (docs/card-threads.md, "The waiting line"). It is drawn with nothing
 * in it too, and never gives back height it reached while the same card
 * version shows at the same width: the card's height follows the thread's,
 * and the stage keeps the card centred, so a row coming and going would move
 * both of its edges on every turn (INF-7551). A new version, a new width or
 * a window resize starts the hold again.
 */
function StatusLine({ version, children }: { version: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState(0);
  const width = useRef(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new version is the trigger.
  useLayoutEffect(() => setHeld(0), [version]);
  // The row's layout height, never its drawn box, which its entrance moves.
  useLayoutEffect(() => {
    const row = children ? ref.current?.firstElementChild : null;
    const tall = row instanceof HTMLElement ? row.offsetHeight : 0;
    // `held` read here measures the row again after a hold started over.
    if (tall > held) setHeld(tall);
  }, [children, held]);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      const now = entry?.contentRect.width ?? 0;
      if (width.current > 0 && Math.abs(now - width.current) > 0.5) setHeld(0);
      width.current = now;
    });
    observer.observe(node);
    const resized = () => setHeld(0);
    window.addEventListener("resize", resized);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", resized);
    };
  }, []);
  return (
    <div
      ref={ref}
      data-thread-status=""
      style={{ flex: "none", minHeight: held > 0 ? `max(${STATUS_LINE}, ${held}px)` : STATUS_LINE }}
    >
      {children}
    </div>
  );
}

/**
 * The waiting line (docs/card-threads.md, "The waiting line"): one quiet
 * sentence in the app's own voice, the host line's tone with no who, saying
 * the reply is saved, what holds it and who goes next. It is derived, not a
 * message: it changes with the task's state and leaves when the author
 * writes.
 */
function WaitingRow({ waiting, entrance }: { waiting: ThreadWaitLine; entrance: boolean }) {
  const [reveal] = useState(entrance);
  return (
    <div
      data-thread-waiting={waiting.on}
      {...(waiting.hold ? { "data-thread-hold": waiting.hold } : {})}
      role="status"
      data-stage-reveal={reveal ? "entrance" : "static"}
      style={{
        fontSize: "var(--text-xs)",
        lineHeight: "var(--leading-body)",
        color: "var(--fg-3)",
      }}
    >
      {waiting.text}
    </div>
  );
}

/**
 * `working` while the author's turn runs, and beside it, on a crewmate's
 * card the captain replied under, what the crewmate did last since the
 * captain's line - the description of the command it runs - so a long piece of work
 * shows itself as it goes (INF-990 friction 3).
 */
function WorkingRow({ entrance, doing }: { entrance: boolean; doing?: string | undefined }) {
  const [reveal] = useState(entrance);
  return (
    <div
      data-thread-working=""
      aria-busy="true"
      data-stage-reveal={reveal ? "entrance" : "static"}
      style={{
        display: "flex",
        alignItems: "baseline",
        gap: 8,
        minWidth: 0,
        fontSize: "var(--text-xs)",
        color: "var(--fg-3)",
      }}
    >
      <span style={{ fontFamily: "var(--font-ui)", flex: "none" }}>{m.cardThreadWorking()}</span>
      {doing && (
        <span
          data-thread-doing=""
          title={doing}
          style={{
            minWidth: 0,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            lineHeight: "var(--leading-body)",
          }}
        >
          {doing}
        </span>
      )}
    </div>
  );
}

/**
 * A line's words as the thread shows them: a captain's line that sent
 * pictures or files shows their own words, its pictures and files drawn
 * apart, never the line naming them or a file's preview; the app's own line
 * reads in the window's language (`hostLineWords`).
 */
function shownText(message: CardMessage): string {
  if (message.who === "captain" && message.words !== undefined) return message.words;
  return message.who === "host" ? hostLineWords(message) : wordedLine(message);
}

/** A collapsed thread's cue for a line that sent no words: the first of what it carried. */
function carriedOnly(message: ThreadLine): string {
  if (message.sent || message.pictures) return m.shellLastTurnPictureOnly();
  const file = message.files?.[0];
  if (file) return file.pasted ? m.sentFilePasted() : file.name;
  const note = message.notes?.[0];
  if (note) return note.comment || m.cardThreadNoComment();
  return message.answers?.length ? settingsCountWords(settingsRows(message.answers).length) : "";
}

/**
 * One line of the thread, from any author: its words, with every recorded
 * task's key in them a link to that task, the card's own task's included
 * (FI3-1271), and every address the opener takes a link to that address.
 * `change` is the revision written with this answer, in the app's own quiet
 * line under it (`threadEntries`).
 */
function Message({ message, change }: { message: ThreadLine; change?: ThreadLine | undefined }) {
  const reveal = useMessageEntrance(message.id, message.at);
  const who = WHO[message.who];
  const host = message.who === "host";
  const time = (
    <span
      data-thread-sending={message.sending ? "" : undefined}
      style={{ ...TIME_STYLE, color: "var(--fg-3)" }}
    >
      {message.sending ? m.phoneCommonSendingEllipsis() : timeOf(message.at)}
    </span>
  );
  return (
    <div
      data-thread-message={message.who}
      data-thread-message-id={message.id}
      data-stage-reveal={reveal ? "entrance" : "static"}
      style={{
        display: "grid",
        gridTemplateColumns: ROW_COLUMNS,
        gap: 8,
        fontSize: host ? "var(--text-xs)" : "var(--text-sm)",
        lineHeight: "var(--leading-body)",
        color: host ? "var(--fg-3)" : "var(--fg-1)",
      }}
    >
      <WhoCell who={message.who} color={host ? "var(--fg-3)" : who.color} />
      <div
        style={{
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
          gap: 3,
        }}
      >
        {host && message.revision ? (
          <RevisionLine message={message} after={time} />
        ) : (
          // Line breaks kept: a multi-line reply reads the way it was typed.
          <span style={{ alignSelf: "stretch", overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}>
            {/* Its pictures are drawn once the first mate's computer has them. */}
            <LinkedText
              text={shownText(message) || (message.pictures ? m.shellLastTurnPictureOnly() : "")}
            />
            {time}
          </span>
        )}
        <Contributor message={message} />
        {message.who === "captain" && message.through ? (
          <span data-thread-through="" style={{ fontSize: "var(--text-xs)", color: "var(--fg-3)" }}>
            {message.through === THROUGH_THE_VOICE
              ? m.uiCallSpoken()
              : m.cardThreadFromCommand({ command: CAPTAIN_COMMAND })}
          </span>
        ) : null}
        {message.notes?.map((note, at) => (
          <div
            key={JSON.stringify([note.key, note.start, note.span, placeKey(note.place)])}
            className="inf-sent-note"
          >
            <NoteAnchor
              cardId={message.cardId}
              note={note}
              mark={markNumbers(message.notes ?? [])[at]}
            />
            <span>{note.comment || m.cardThreadNoComment()}</span>
          </div>
        ))}
        {message.who === "captain" && <SentRows sent={message.sent} files={message.files} />}
        {host && !message.revision && isRevisedLine(message.text) && (
          <span data-revision-unavailable="">{m.cardRevisionLinksUnavailable()}</span>
        )}
        {change && <RevisionLine message={change} />}
        {change && change.contributor?.label !== message.contributor?.label && (
          <Contributor message={change} />
        )}
        {message.who === "captain" && message.answers?.length ? (
          <ReplySettings answers={message.answers} at={message.at} />
        ) : null}
      </div>
    </div>
  );
}

/** Who wrote a line that is not the card's own author's, and whether it came after the card closed. */
function Contributor({ message }: { message: CardMessage }) {
  if (!message.contributor && !message.clarification) return null;
  return (
    <span data-thread-contributor="" style={{ fontSize: "var(--text-xs)", color: "var(--fg-3)" }}>
      {contributorWords({
        host: message.who === "host",
        ...(message.contributor ? { label: message.contributor.label } : {}),
        ...(message.clarification ? { clarification: true } : {}),
      })}
    </span>
  );
}

/** One readable line of a reply's settings: a key, its value, and for a question whether he changed it. */
type SettingsRow = { key: string; value: string; state?: "changed" | "as proposed" };

/**
 * A reply's settings as readable rows: a staged JSON snapshot opens into
 * one row per leaf, keyed by its dotted path (and its name, beside other
 * answers); a question reads as the label he picked, or its value, then
 * the words written under its Something else row, in quotes.
 */
export function settingsRows(answers: readonly CardAnswer[]): SettingsRow[] {
  const rows: SettingsRow[] = [];
  for (const answer of answers) {
    if (!answer.json) {
      const picked = answer.values.map((value, index) => answer.labels?.[index] || value);
      if (answer.written !== undefined) picked.push(`“${answer.written}”`);
      rows.push({
        key: answer.name,
        value: picked.length === 0 ? m.cardThreadNoAnswer() : picked.join(", "),
        state: answer.changed ? "changed" : "as proposed", // i18n-exempt: not shown (a state, worded by SETTING_STATE_WORDS)
      });
      continue;
    }
    const raw = answer.values[0] ?? "";
    let snapshot: unknown = raw;
    try {
      snapshot = JSON.parse(raw);
    } catch {
      // Not JSON after all: its text is the value.
    }
    const before = rows.length;
    leafRows(snapshot, answers.length > 1 ? answer.name : "", rows);
    if (rows.length === before) {
      rows.push({ key: answer.name, value: typeof snapshot === "string" ? snapshot : raw });
    }
  }
  return rows;
}

function leafRows(value: unknown, path: string, rows: SettingsRow[]): void {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    for (const [key, inner] of Object.entries(value)) {
      leafRows(inner, path ? `${path}.${key}` : key, rows);
    }
    return;
  }
  if (!path) return;
  rows.push({ key: path, value: typeof value === "string" ? value : JSON.stringify(value) });
}

/**
 * The settings a captain's reply carried, kept apart from his words
 * (FI3-617, treatment A): one quiet mono line under them, collapsed by
 * default, that opens a boxed panel of readable rows. The author still
 * reads words and settings together; this only stops the thread showing
 * them as if he typed them.
 */
function ReplySettings({ answers, at }: { answers: readonly CardAnswer[]; at: number }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const rows = useMemo(() => settingsRows(answers), [answers]);
  useOpenedInView(open, toggleRef, panelRef);
  return (
    <>
      <button
        ref={toggleRef}
        type="button"
        data-thread-settings-toggle=""
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((was) => !was)}
      >
        <span data-thread-settings-caret="" aria-hidden="true" />
        {settingsCountWords(rows.length)}
      </button>
      {open && (
        <section
          ref={panelRef}
          id={panelId}
          aria-label={m.cardThreadSettingsSent({ time: timeOf(at) })}
          data-thread-settings=""
        >
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region is reached by keyboard. */}
          <div data-thread-settings-scroll="" tabIndex={0}>
            <dl data-thread-settings-rows="">
              {rows.map((row, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: rows are fixed for the message.
                <SettingsRowView key={index} row={row} />
              ))}
            </dl>
          </div>
          <div data-thread-settings-note="">{m.cardThreadSettingsNote()}</div>
        </section>
      )}
    </>
  );
}

/** A settings row's state, worded when shown. */
const SETTING_STATE_WORDS: Record<NonNullable<SettingsRow["state"]>, () => string> = {
  changed: m.cardThreadSettingChanged,
  "as proposed": m.cardThreadSettingAsProposed,
};

function SettingsRowView({ row }: { row: SettingsRow }) {
  return (
    <>
      <dt>{row.key}</dt>
      <dd>
        {row.value}
        {row.state && (
          <span data-thread-settings-state="">
            {FACT_GAP}
            {SETTING_STATE_WORDS[row.state]()}
          </span>
        )}
      </dd>
    </>
  );
}

/**
 * The in-place rung's head control (`card` · `thread · N`): it needs a stage
 * under 720px, which the window's 960px minimum never gives and the card
 * overlay's narrow panel always does (docs/card-overlay.md).
 */
export function ThreadSegments({
  showing,
  count,
  onShow,
}: {
  showing: "card" | "thread";
  count: number;
  onShow: (which: "card" | "thread") => void;
}) {
  const options: { key: "card" | "thread"; label: string }[] = [
    { key: "card", label: m.cardThreadCard() },
    { key: "thread", label: threadCountWords(count) },
  ];
  return (
    <div
      data-thread-segments={showing}
      style={{
        display: "inline-flex",
        border: "1px solid var(--line-1)",
        borderRadius: "var(--radius-s)",
        overflow: "hidden",
        fontFamily: "var(--font-ui)",
        fontSize: "var(--text-sm)",
        flexShrink: 0,
      }}
    >
      {options.map((option) => (
        <button
          key={option.key}
          type="button"
          onClick={() => onShow(option.key)}
          style={{
            padding: "4px 10px",
            border: "none",
            cursor: "pointer",
            font: "inherit",
            background: showing === option.key ? "var(--accent-dim)" : "transparent",
            color: showing === option.key ? "var(--fg-1)" : "var(--fg-3)",
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
