import { fileSizeWords } from "@shared/attachments";
import { FACT_GAP } from "@shared/factGap";
import * as m from "@shared/i18n/messages.generated";
import { isSafeCardHref, OPEN_EXTERNAL_HREF_MAX, splitCardBodyUrls } from "@shared/linkify";
import { viewableType } from "@shared/viewableFiles";
import {
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Markdown } from "../../../panels/knowledge/markdown";
import { PictureViewer } from "../design/cards/PictureViewer";
import { TextReader } from "../design/cards/TextReader";
import { Button } from "../design/core/Button";
import { fileTree } from "./fileTree";
import { EntryHead, useCloseShown } from "./ListPage";
import { FolderTree } from "./ListTree";
import { LABEL_GAP, ROW_GAP, SETTINGS_QUIET_TEXT, SettingError } from "./settingRows";
import "../../../panels/knowledge/browser.css";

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

/** A runbook folder's file names as it was read: null names are a read still out. */
export type FileList = { names: string[] | null; failed: boolean };

const UNREAD: FileList = { names: null, failed: false };

/**
 * The file lists of the folders asked for, by runbook id, the personal folder's
 * under "". Each is read again when another is asked for, and keeps what it
 * showed until the new read answers.
 */
export function useFileLists(wanted: readonly (string | null)[]): (id: string) => FileList {
  const [lists, setLists] = useState<Record<string, FileList>>({});
  const asked = JSON.stringify([...new Set(wanted.filter((id) => id !== null))].sort());
  useEffect(() => {
    let current = true;
    for (const id of JSON.parse(asked) as string[]) {
      const keep = (list: FileList) => {
        if (current) setLists((was) => ({ ...was, [id]: list }));
      };
      window.infinitary.settings.runbookFiles(id || undefined).then(
        (names) => keep({ names, failed: false }),
        () => keep({ names: null, failed: true }),
      );
    }
    return () => {
      current = false;
    };
  }, [asked]);
  return (id) => lists[id] ?? UNREAD;
}

/** What is said where a folder has no rows to show. */
export function fileListNote({ names, failed }: FileList): string | null {
  if (failed) return m.settingsRunbooksOpenFailed();
  return names?.length === 0 ? m.settingsRunbooksFilesEmpty() : null;
}

/** The heading of a folder's files. A window on the first mate's own computer names no other. */
export function filesTitle(computer: string): string {
  return computer ? m.settingsRunbooksFilesOn({ computer }) : m.settingsRunbooksFilesHere();
}

type Shown = { size: number; src: string } | { size: number; text: string };

function useFile(id: string | undefined, path: string) {
  const [file, setFile] = useState<{ shown: Shown | null; failed: boolean }>({
    shown: null,
    failed: false,
  });
  useEffect(() => {
    const controller = new AbortController();
    readFile(id, path, controller.signal).then(
      (read) => {
        if (controller.signal.aborted) return;
        const shown =
          "picture" in read
            ? { size: read.size, src: read.picture }
            : { size: read.size, text: read.text };
        setFile({ shown, failed: false });
      },
      () => {
        if (!controller.signal.aborted) setFile({ shown: null, failed: true });
      },
    );
    return () => controller.abort();
  }, [id, path]);
  return file;
}

/** An address in a file's Markdown, opened in the default browser through the app's opener. */
function FileLink({ address, children }: { address: string; children: ReactNode }) {
  // A middle press fires auxclick, never click; left alone, the window-open
  // handler takes it, which opens only github.com.
  const open = (event: MouseEvent) => {
    if (event.button > 1) return;
    event.preventDefault();
    if (!event.nativeEvent.isTrusted) return;
    void window.infinitary.app.openExternal(address).catch(() => {});
  };
  return (
    <a
      href={address}
      onClick={open}
      onAuxClick={open}
      style={{ color: "var(--accent)", textDecoration: "underline", textUnderlineOffset: 2 }}
    >
      {children}
    </a>
  );
}

/**
 * A Markdown file, drawn: a runbook's guide, another of its files, or a page of
 * an automation's notes. A link the app's opener would refuse, such as one to
 * a file beside it, stays as written.
 */
export function FileMarkdown({ source }: { source: string }) {
  return (
    <Markdown
      source={source}
      file
      say={(text) =>
        splitCardBodyUrls(text).map((part, at) =>
          part.type === "url" ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: the parts are split whole from one text
            <FileLink key={at} address={part.value}>
              {part.value}
            </FileLink>
          ) : (
            part.value
          ),
        )
      }
      link={(address, words) =>
        address.length <= OPEN_EXTERNAL_HREF_MAX && isSafeCardHref(address) ? (
          <FileLink address={address}>{words}</FileLink>
        ) : null
      }
    />
  );
}

/** A file's words, drawn where they are Markdown and as written elsewhere, or its picture as an image. */
function FileContent({ path, shown }: { path: string; shown: Shown }) {
  if ("text" in shown && /\.(?:md|markdown)$/i.test(path))
    return (
      <div
        // biome-ignore lint/a11y/noNoninteractiveTabindex: Tab reaches the words, to copy them
        tabIndex={0}
        data-runbook-reader=""
        dir="auto"
        style={DRAWN}
      >
        <FileMarkdown source={shown.text} />
      </div>
    );
  return "src" in shown ? (
    <img src={shown.src} alt={path} style={PICTURE} />
  ) : (
    <pre
      // biome-ignore lint/a11y/noNoninteractiveTabindex: Tab reaches the words, to copy them
      tabIndex={0}
      data-runbook-reader=""
      dir="auto"
      style={TEXT}
    >
      {shown.text}
    </pre>
  );
}

/**
 * A runbook's file, read only, in the place of the runbook's page: its name,
 * then the folder it is in, its size and Close. Its caller keys it by `path`.
 */
export function RunbookFile({ id, name, path }: { id: string; name: string; path: string }) {
  const close = useCloseShown();
  const { shown, failed } = useFile(id, path);
  const parts = path.split("/");
  const file = parts.pop() as string;
  return (
    <div data-setting={`runbook-${id}`}>
      <section data-runbook-file="" aria-label={path}>
        <EntryHead
          name={file}
          state={[
            [name, ...parts].join(" / "),
            shown && fileSizeWords(shown.size),
            m.settingsRunbooksFileReadOnly(),
          ]
            .filter(Boolean)
            .join(FACT_GAP)}
          actions={
            <Button size="sm" variant="ghost" data-runbook-file-close="" onClick={close}>
              {m.settingsRunbooksFileClose()}
            </Button>
          }
        />
        <div style={{ marginBlockStart: ROW_GAP }}>
          {shown ? (
            <FileContent path={path} shown={shown} />
          ) : failed ? (
            <SettingError error={m.settingsRunbooksFileFailed()} />
          ) : (
            <span>{m.uiButtonPending()}</span>
          )}
        </div>
      </section>
    </div>
  );
}

/**
 * The personal folder's files, which a window on another computer lists on the
 * overview. A picked file shows under them until Close or Esc.
 */
export function PersonalFiles({ computer }: { computer: string }) {
  const list = useFileLists([""])("");
  const rows = useMemo(() => (list.names ? fileTree(list.names) : null), [list.names]);
  const [path, setPath] = useState<string | null>(null);
  const box = useRef<HTMLElement>(null);
  const back = () => {
    box.current
      ?.querySelector<HTMLElement>(`[data-list-child="${CSS.escape(path ?? "")}"]`)
      ?.focus();
    setPath(null);
  };
  const note = fileListNote(list);
  return (
    <section
      ref={box}
      data-runbook-files=""
      aria-label={filesTitle(computer)}
      style={{
        marginBlockStart: ROW_GAP,
        paddingBlockStart: ROW_GAP,
        borderBlockStart: "1px solid var(--line-1)",
      }}
    >
      {!rows && !note && <span>{m.uiButtonPending()}</span>}
      {note && <p role="status">{note}</p>}
      {rows && (
        <FolderTree nodes={rows} label={filesTitle(computer)} current={path} onPick={setPath} />
      )}
      {path && <PersonalFile key={path} path={path} onClose={back} />}
    </section>
  );
}

function PersonalFile({ path, onClose }: { path: string; onClose: () => void }) {
  const { shown, failed } = useFile(undefined, path);
  return (
    <section
      data-runbook-file=""
      aria-label={path}
      style={{ marginBlockStart: ROW_GAP }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        // Esc puts the file away before the list page takes the key.
        event.preventDefault();
        event.stopPropagation();
        onClose();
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
        <span style={{ flex: "1 1 auto", minWidth: 0, overflowWrap: "anywhere" }}>{path}</span>
        {shown && (
          <span style={{ fontFamily: "var(--font-mono)", color: SETTINGS_QUIET_TEXT }}>
            {fileSizeWords(shown.size)}
          </span>
        )}
        <Button size="sm" variant="ghost" onClick={onClose}>
          {m.settingsRunbooksFileClose()}
        </Button>
      </div>
      {shown && <FileContent path={path} shown={shown} />}
      {failed && <SettingError error={m.settingsRunbooksFileFailed()} />}
    </section>
  );
}

/** A file as `FileButtons` reads it: a picture, or text. */
export type ReadFile = { picture: Blob } | { text: string; size: number };

/**
 * Opens one of a folder's files at a time in the window's own reader: text as
 * text, a picture in the picture viewer. Draw `shown` once beside the buttons.
 */
export function useFileReader(
  /** What the reader is called. */
  title: string,
  read: (name: string, signal: AbortSignal) => Promise<ReadFile>,
) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [shown, setShown] = useState<
    { name: string; src: string } | { name: string; text: string; size: number } | null
  >(null);
  const opener = useRef<HTMLButtonElement>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    request.current = controller;
    return () => controller.abort();
  }, []);

  const open = async (name: string, button: HTMLButtonElement) => {
    const signal = request.current?.signal;
    if (!signal || pending) return;
    opener.current = button;
    setPending(name);
    setError(null);
    try {
      const file = await read(name, signal);
      const next =
        "picture" in file
          ? { name, src: await dataAddress(file.picture) }
          : { name, text: file.text, size: file.size };
      if (!signal.aborted) setShown(next);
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
  return {
    open,
    pending,
    shown: (
      <>
        <SettingError error={error} />
        {shown &&
          ("src" in shown ? (
            <PictureViewer
              title={title}
              pictures={[{ src: shown.src, alt: shown.name, width: 0, height: 0 }]}
              index={0}
              onClose={back}
            />
          ) : (
            <TextReader
              marker="data-runbook-reader"
              label={title}
              name={shown.name}
              size={fileSizeWords(shown.size)}
              content={{ text: shown.text }}
              closeLabel={m.uiPictureViewerClose()}
              onClose={back}
            />
          ))}
      </>
    ),
  };
}

/** A folder's files as buttons, each opening its file. */
export function FileButtons({
  title,
  names,
  busy = false,
  read,
}: {
  title: string;
  names: readonly string[];
  busy?: boolean;
  read: (name: string, signal: AbortSignal) => Promise<ReadFile>;
}) {
  const reader = useFileReader(title, read);
  return (
    <>
      <div
        aria-busy={busy}
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: LABEL_GAP,
          maxHeight: "30vh",
          overflow: "auto",
          padding: "var(--space-1)",
        }}
      >
        {names.map((name) => (
          <Button
            key={name}
            size="sm"
            variant="secondary"
            pending={reader.pending === name}
            disabled={reader.pending !== null}
            style={{ whiteSpace: "normal", overflowWrap: "anywhere", maxWidth: "100%" }}
            onClick={(event) => void reader.open(name, event.currentTarget)}
          >
            {name}
          </Button>
        ))}
      </div>
      {reader.shown}
    </>
  );
}

const PICTURE: CSSProperties = { display: "block", maxWidth: "100%" };

/** A runbook's Markdown, no wider than reads well, its words selectable to copy. */
export const DRAWN: CSSProperties = { maxWidth: "66ch", userSelect: "text" };

const TEXT: CSSProperties = {
  margin: 0,
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
  fontFamily: "var(--font-mono)",
  fontSize: "var(--text-sm)",
  color: "var(--fg-1)",
  userSelect: "text",
};
