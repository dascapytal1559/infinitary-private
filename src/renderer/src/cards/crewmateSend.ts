import type { AttachedFile } from "@shared/attachments";
import type { CardNote } from "@shared/cardNotes";
import { CARD_REPLY_MAX_CHARS } from "@shared/cards";
import type { PastedText } from "@shared/composer";
import * as m from "@shared/i18n/messages.generated";
import { messagePicturesGo, picturesBytes, toTurnFile } from "@shared/pictureSets";
import { picturesRefusal, takesAnyFiles, takesPictureSets } from "../app/composer";
import { useShellStore } from "../app/store";
import { isPreparing } from "../attachments/intake";
import type { ImageAttachment } from "../design";
import { forgetMarked, markedPictureCount, markedPictures, pageQueue } from "./markedPictures";

const NO_PASTES: PastedText[] = [];
const NO_FILES: AttachedFile[] = [];
const NO_IMAGES: ImageAttachment[] = [];
const NO_NOTES: CardNote[] = [];

/**
 * Sends the line waiting in a task's crewmate box: its words with the notes,
 * pictures and files held under `pageQueue(taskId)`. The Crewmate tab's box
 * and the thread beside the task's record share the draft and this send.
 */
export async function sendCrewmateLine(taskId: string): Promise<void> {
  const pageNotes = pageQueue(taskId);
  const setRefusal = (why: string) =>
    useShellStore.setState((s) => ({ replyErrors: { ...s.replyErrors, [pageNotes]: why } }));
  const change = (value: string) => useShellStore.getState().setReplyDraft(pageNotes, value);
  const text = (useShellStore.getState().replyDrafts[pageNotes] ?? "").trim();
  // Read now: a note queued by the key that sends is already in the queue.
  const held = useShellStore.getState();
  const queued = held.replyNotes[pageNotes] ?? NO_NOTES;
  const chosen = held.replyImages[pageNotes] ?? NO_IMAGES;
  const pasted = held.replyPastes[pageNotes] ?? NO_PASTES;
  const keptFiles = held.replyFiles[pageNotes] ?? NO_FILES;
  if (
    held.sendingReplies[pageNotes] ||
    (!text &&
      queued.length === 0 &&
      chosen.length === 0 &&
      pasted.length === 0 &&
      keptFiles.length === 0) ||
    text.length > CARD_REPLY_MAX_CHARS
  )
    return;
  // A file still being read, or more pictures/files than the home takes in one message, keep the
  // line here.
  const sets = takesPictureSets(held);
  const holdNotice = isPreparing(pageNotes)
    ? ("files-preparing" as const)
    : !messagePicturesGo(
          markedPictureCount(pageNotes, queued) + chosen.length,
          picturesBytes(chosen),
          sets,
        )
      ? picturesRefusal(sets)
      : keptFiles.length > 0 && !takesAnyFiles(held)
        ? ("file-other-mac" as const)
        : undefined;
  if (holdNotice) {
    held.showReplyNotice(pageNotes, holdNotice);
    return;
  }
  useShellStore.setState((s) => ({
    sendingReplies: { ...s.sendingReplies, [pageNotes]: true },
    replyErrors: Object.fromEntries(
      Object.entries(s.replyErrors).filter(([key]) => key !== pageNotes),
    ),
  }));
  try {
    // Each marked picture of the page rides the line as one picture, drawn as it was marked,
    // after the pictures given to the box.
    const marked = queued.length ? await markedPictures(pageNotes, queued) : [];
    const pictures = [
      ...chosen.map((image) => ({
        mimeType: image.mimeType,
        data: image.data,
        ...(image.name ? { name: image.name } : {}),
      })),
      ...marked,
    ];
    const more =
      queued.length || pictures.length || pasted.length || keptFiles.length
        ? {
            ...(queued.length ? { notes: queued } : {}),
            ...(pictures.length ? { images: pictures } : {}),
            ...(pasted.length
              ? { files: pasted.map(({ text, name }) => ({ text, ...(name ? { name } : {}) })) }
              : {}),
            ...(keptFiles.length ? { attachedFiles: keptFiles.map(toTurnFile) } : {}),
          }
        : undefined;
    // A mark is weighed once drawn: past what the home takes now the line and all it carries
    // stay, and the box says why.
    const drawnSets = takesPictureSets(useShellStore.getState());
    if (!messagePicturesGo(pictures.length, picturesBytes(pictures), drawnSets)) {
      useShellStore.getState().showReplyNotice(pageNotes, picturesRefusal(drawnSets));
      return;
    }
    const result = await window.infinitary.task.steer(taskId, text, more);
    if (result.ok) {
      change("");
      // What left with the line leaves the box; anything given while it was leaving stays.
      useShellStore.setState((s) => ({
        replyImages: {
          ...s.replyImages,
          [pageNotes]: (s.replyImages[pageNotes] ?? []).filter((one) => !chosen.includes(one)),
        },
        replyPastes: {
          ...s.replyPastes,
          [pageNotes]: (s.replyPastes[pageNotes] ?? []).filter((one) => !pasted.includes(one)),
        },
        replyFiles: {
          ...s.replyFiles,
          [pageNotes]: (s.replyFiles[pageNotes] ?? []).filter((one) => !keptFiles.includes(one)),
        },
        replyNotices: Object.fromEntries(
          Object.entries(s.replyNotices).filter(([key]) => key !== pageNotes),
        ),
      }));
      if (queued.length) {
        useShellStore.setState((s) => ({
          replyNotes: {
            ...s.replyNotes,
            [pageNotes]: (s.replyNotes[pageNotes] ?? []).filter((note) => !queued.includes(note)),
          },
        }));
        // The line left with its marked pictures: this window keeps none of them.
        forgetMarked(pageNotes, []);
      }
    } else setRefusal(result.text);
  } catch (caught) {
    // The home's own reason, such as an update it needs, says more than a general failure.
    setRefusal((caught instanceof Error && caught.message) || m.cardCrewmateSendFailed());
  } finally {
    useShellStore.setState((s) => {
      const { [pageNotes]: _sent, ...rest } = s.sendingReplies;
      return { sendingReplies: rest };
    });
  }
}
