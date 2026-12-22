import { fileSizeWords } from "@shared/attachments";
import * as m from "@shared/i18n/messages.generated";
import { viewableType } from "@shared/viewableFiles";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { Button } from "../design/core/Button";
import { LABEL_GAP, ROW_GAP, SETTINGS_QUIET_TEXT, SettingError } from "./settingRows";

/** No runbook file loads as a page: even HTML, SVG and panel source open as plain text. */
async function readFile(
  id: string | undefined,
  file: string,
  signal: AbortSignal,
): Promise<{ picture: string; size: number } | { text: string; size: number }> {
  const pieces: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  let size: number | undefined;
  do {
    const next = await window.infinitary.settings.readRunbook(id, file, offset);
    signal.throwIfAborted();
    const bytes = Uint8Array.from(atob(next.data), (c) => c.charCodeAt(0));
    if ((size !== undefined && next.size !== size) || (bytes.length === 0 && next.size !== 0))
      throw new Error(m.settingsRunbooksFileFailed());
    pieces.push(bytes);
    offset += bytes.length;
    size = next.size;
  } while (offset < size);
  const type = pieces[0] && viewableType(pieces[0]);
  if (type?.kind === "picture")
    return { picture: await dataAddress(new Blob(pieces, { type: type.type })), size };
  return { text: await new Blob(pieces).text(), size };
}

/** The window's content policy admits `data:` pictures and refuses `blob:` ones (`src/shared/csp.ts`). */
function dataAddress(picture: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(picture);
  });
}

export function RunbookFiles({ id, computer }: { id: string | undefined; computer: string }) {
  const [files, setFiles] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [shown, setShown] = useState<
    | { name: string; size: number; src: string }
    | { name: string; size: number; text: string }
    | null
  >(null);
  const opener = useRef<HTMLButtonElement>(null);
  const reading = useRef<HTMLElement>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    request.current = controller;
    void window.infinitary.settings.runbookFiles(id).then(
      (names) => {
        if (!controller.signal.aborted) setFiles(names);
      },
      () => {
        if (!controller.signal.aborted) setError(m.settingsRunbooksOpenFailed());
      },
    );
    return () => controller.abort();
  }, [id]);
  // A picked file takes focus where it shows, so the keys scroll it and Esc puts it away at once.
  useEffect(() => {
    if (shown) reading.current?.focus();
  }, [shown]);

  const open = async (name: string, button: HTMLButtonElement) => {
    const signal = request.current?.signal;
    if (!signal || pending) return;
    opener.current = button;
    setPending(name);
    setError(null);
    try {
      const file = await readFile(id, name, signal);
      if (!signal.aborted)
        setShown(
          "picture" in file
            ? { name, size: file.size, src: file.picture }
            : { name, size: file.size, text: file.text },
        );
    } catch {
      if (!signal.aborted) setError(m.settingsRunbooksFileFailed());
    } finally {
      if (!signal.aborted) setPending(null);
    }
  };
  const back = () => {
    setShown(null);
    opener.current?.focus();
  };
  // A window on the first mate's own computer has no other computer to name.
  const title = computer ? m.settingsRunbooksFilesOn({ computer }) : m.settingsRunbooksFilesHere();
  return (
    <section
      data-runbook-files=""
      aria-label={title}
      style={{
        flex: "0 0 100%",
        minWidth: 0,
        marginBlockStart: ROW_GAP,
        paddingBlockStart: ROW_GAP,
        borderBlockStart: "1px solid var(--line-1)",
      }}
    >
      {id && (
        <div
          style={{
            color: SETTINGS_QUIET_TEXT,
            fontSize: "var(--text-sm)",
            overflowWrap: "anywhere",
            marginBlockEnd: LABEL_GAP,
          }}
        >
          {title}
        </div>
      )}
      {!files && !error && <span>{m.uiButtonPending()}</span>}
      {files?.length === 0 ? (
        <span>{m.settingsRunbooksFilesEmpty()}</span>
      ) : (
        <div
          aria-busy={!files && !error}
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: LABEL_GAP,
            maxHeight: "30vh",
            overflow: "auto",
            padding: "var(--space-1)",
          }}
        >
          {files?.map((name) => (
            <Button
              key={name}
              size="sm"
              variant="secondary"
              pending={pending === name}
              disabled={pending !== null}
              aria-pressed={shown?.name === name}
              style={{
                whiteSpace: "normal",
                overflowWrap: "anywhere",
                maxWidth: "100%",
                ...(shown?.name === name ? PICKED : {}),
              }}
              onClick={(event) => void open(name, event.currentTarget)}
            >
              {name}
            </Button>
          ))}
        </div>
      )}
      <SettingError error={error} />
      {shown && (
        <section
          data-runbook-file=""
          aria-label={shown.name}
          style={{ marginBlockStart: ROW_GAP }}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            // Esc puts the file away before the list page closes the whole entry.
            event.preventDefault();
            event.stopPropagation();
            back();
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: LABEL_GAP,
              marginBlockEnd: LABEL_GAP,
              fontSize: "var(--text-sm)",
            }}
          >
            <span style={{ flex: "1 1 auto", minWidth: 0, overflowWrap: "anywhere" }}>
              {shown.name}
            </span>
            <span style={{ fontFamily: "var(--font-mono)", color: SETTINGS_QUIET_TEXT }}>
              {fileSizeWords(shown.size)}
            </span>
            <Button size="sm" variant="ghost" onClick={back}>
              {m.settingsRunbooksFileClose()}
            </Button>
          </div>
          {"src" in shown ? (
            <img
              ref={(node) => {
                reading.current = node;
              }}
              tabIndex={-1}
              src={shown.src}
              alt={shown.name}
              style={{ ...SHOWN, display: "block", maxWidth: "100%", objectFit: "contain" }}
            />
          ) : (
            <pre
              ref={(node) => {
                reading.current = node;
              }}
              // biome-ignore lint/a11y/noNoninteractiveTabindex: the keys scroll a long file
              tabIndex={0}
              data-runbook-reader=""
              dir="auto"
              style={{ ...SHOWN, ...TEXT }}
            >
              {shown.text}
            </pre>
          )}
        </section>
      )}
    </section>
  );
}

/** A picked file stays inside the entry, no taller than most of the window. */
const SHOWN: CSSProperties = {
  margin: 0,
  maxHeight: "60vh",
  borderRadius: "var(--radius-m)",
  border: "1px solid var(--line-1)",
};

/** The open list row's ground (`ListPage`, "The list"); a button's words are already at 500. */
const PICKED: CSSProperties = { background: "var(--accent-dim)" };

const TEXT: CSSProperties = {
  overflow: "auto",
  padding: "var(--space-3)",
  background: "var(--bg-2)",
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
  fontFamily: "var(--font-mono)",
  fontSize: "var(--text-sm)",
  color: "var(--fg-1)",
  userSelect: "text",
};
