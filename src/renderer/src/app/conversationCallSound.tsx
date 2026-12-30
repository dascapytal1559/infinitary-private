import type { KeptCall } from "@shared/callWords";
import type { FileViewAnswer } from "@shared/fileViewer";
import { formatTime } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { type RefObject, useEffect, useRef, useState } from "react";
import { CARD_FILE_WORDS, cardFileNotSavedWords, cardFileSavedWords } from "../cards/cardFileWords";
import { FileViewer } from "../cards/FileViewer";
import { Button } from "../design/core/Button";
import { focusWithRing } from "../design/focus";

/**
 * Play on a call's line (docs/live-voice/kept-sound.md): the call's sound in
 * the app's own file viewer, whose Save puts it in this computer's Downloads.
 */

/** A shorter wait shows nothing, so a quick answer never flashes. */
const WAIT_SHOWS_MS = 100;

type Opening = "no" | "asked" | "slow" | "failed";

export function CallSoundPlay({
  call,
  button,
}: {
  call: KeptCall;
  button: RefObject<HTMLButtonElement | null>;
}) {
  const [opening, setOpening] = useState<Opening>("no");
  const [view, setView] = useState<FileViewAnswer | null>(null);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  useEffect(() => {
    if (opening !== "asked") return;
    const slow = setTimeout(() => setOpening("slow"), WAIT_SHOWS_MS);
    return () => clearTimeout(slow);
  }, [opening]);

  const play = () => {
    if (opening === "asked" || opening === "slow" || view) return;
    setOpening("asked");
    window.infinitary.conversation.viewCallSound(call.callId).then(
      (answer) => {
        const refused = "refused" in answer;
        // A paired browser plays no file (docs/browser-door.md), and the viewer's Save still takes it.
        if (refused && answer.refused !== "not-viewable") return setOpening("failed");
        // The line went while its file opened, so no viewer is left to close it.
        if (!here.current)
          return refused ? undefined : void window.infinitary.cards.closeView(answer.id);
        setOpening("no");
        setView(answer);
      },
      () => setOpening("failed"),
    );
  };

  return (
    <>
      {opening === "failed" && <span role="alert">{CARD_FILE_WORDS.openFailed}</span>}
      <Button
        ref={button}
        size="sm"
        variant="secondary"
        aria-busy={opening === "slow" || undefined}
        off={opening === "slow"}
        onClick={play}
      >
        {m.uiPictureViewerPlay()}
      </Button>
      {view && (
        <CallSoundViewer
          call={call}
          view={view}
          onClose={() => {
            setView(null);
            if (button.current) focusWithRing(button.current);
          }}
        />
      )}
    </>
  );
}

function CallSoundViewer({
  call,
  view,
  onClose,
}: {
  call: KeptCall;
  view: FileViewAnswer;
  onClose: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [saveLine, setSaveLine] = useState<string>();
  const name = m.shellConversationCallAt({
    time: formatTime(call.startedAt, { hour: "numeric", minute: "2-digit" }),
  });
  return (
    <FileViewer
      name={name}
      open={() => Promise.resolve(view)}
      saving={saving}
      saveLine={saveLine}
      onSave={() => {
        if (saving) return;
        setSaving(true);
        window.infinitary.conversation
          .saveCallSound(call.callId)
          .then(
            (saved) => setSaveLine(cardFileSavedWords(saved.savedAs)),
            () => setSaveLine(cardFileNotSavedWords("name" in view ? view.name : name)),
          )
          .finally(() => setSaving(false));
      }}
      onClose={onClose}
    />
  );
}
