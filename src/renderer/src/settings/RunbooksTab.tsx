import { addedStateLine } from "@shared/addedItemWords";
import { formatList, formatNumber } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { lockSetBy } from "@shared/managedPolicy";
import type { RunbookAbout, RunbookView } from "@shared/runbooks";
import {
  RUNBOOK_VIEW_NOTE,
  runbookDescription,
  runbookExamples,
  runbookName,
  runbookPanelTitles,
} from "@shared/runbookWords";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { followPolicyChanges } from "../app/followPolicy";
import { useCommandKeys } from "../app/keyHints";
import { useShellStore } from "../app/store";
import { Button } from "../design/core/Button";
import { Switch } from "../design/core/Switch";
import { isView } from "../devices/viewWords";
import { AddedLines, AddedPress, RemoveAsk, updateAdded } from "./AddedItemRow";
import { CommunityDoor } from "./CommunityDoor";
import { fileTree } from "./fileTree";
import {
  AskAboutThis,
  EntryFacts,
  EntryHead,
  EntryTree,
  type ListEntry,
  type ListGroup,
  type ListMark,
  ListPage,
  Mark,
  useOpenEntry,
} from "./ListPage";
import type { ListBranch } from "./ListTree";
import { ProjectRunbookLines, ProjectRunbookSwitch } from "./ProjectRunbookRows";
import { PolicyLockedLine, PolicySourcesLine, useManagedPolicy } from "./policyLock";
import {
  DRAWN,
  type FileList,
  FileMarkdown,
  fileListNote,
  filesTitle,
  PersonalFiles,
  RunbookFile,
  useFileLists,
} from "./RunbookFiles";
import { ShareButton, ShareSaid, type Sharing, useShare } from "./ShareItem";
import { SettingError } from "./settingRows";
import { useSettingSave } from "./useSettingSave";

// A built-in's guide and moment are its runbook.json's and guide's own English.
const BUILT_IN_WRITTEN_IN = "en";

/**
 * Settings → Runbooks (docs/runbooks.md, "In Settings"): every runbook as a
 * row of the shared list page, yours first, then the built-ins, then each
 * project's own. The open one carries its switch, View and what the policy
 * says of it, then who reads it, when, what it adds and its guide, read only.
 */
export function RunbooksTab() {
  const saved = useSettingSave(() => window.infinitary.settings.getRunbooks());
  const thisMac = useShellStore((s) => s.thisMac);
  const sharing = useShare();
  const remote = isView(thisMac);
  const canOpen = !remote || thisMac.homeSettings === true;
  const computer = remote ? thisMac.name : "";
  const [find, setFind] = useState("");
  const [open, setOpen] = useOpenEntry("runbooks", setFind);
  // Whether a window on another computer lists the files of the personal folder.
  const [personalShown, setPersonalShown] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // One runbook's files stand unfolded at a time, until the page is left.
  const [unfolded, setUnfolded] = useState<string | null>(null);
  const [file, setFile] = useState<{ book: string; path: string } | null>(null);
  useEffect(() => {
    void saved.refresh();
  }, [saved.refresh]);
  // A policy that locks a runbook, or lets one go, changes what each row
  // serves, so the list is read again whenever the policy changes.
  useEffect(() => followPolicyChanges(() => void saved.refresh()), [saved.refresh]);
  useEffect(
    () => window.infinitary.settings.onAddedChange(() => void saved.refresh()),
    [saved.refresh],
  );

  const books = saved.value ?? [];
  const book = books.find((one) => one.id === open);
  const hasFiles = (one: RunbookView) =>
    canOpen && !one.project && !one.policyBlocked && !one.error && !one.policyOff;
  const listed = (id: string | null) =>
    books.some((one) => one.id === id && hasFiles(one)) ? id : null;
  const files = useFileLists([listed(unfolded), listed(open)]);
  const path = book && hasFiles(book) && file?.book === book.id ? file.path : null;
  const entry = (one: RunbookView) =>
    entryOf(
      one,
      hasFiles(one) ? branchOf(one, files(one.id), unfolded === one.id, computer) : undefined,
    );

  const viewFolder = async (id?: string) => {
    if (remote) {
      setPersonalShown(!personalShown);
      return;
    }
    setOpening(id ?? "personal");
    setError(null);
    try {
      if (id) await window.infinitary.settings.viewRunbook(id);
      else await window.infinitary.settings.openRunbooksFolder();
    } catch {
      setError(m.settingsRunbooksOpenFailed());
    } finally {
      setOpening(null);
    }
  };

  const words = find.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const found = books.filter((one) => {
    const text = [runbookName(one), runbookDescription(one), one.project?.name]
      .join("\n")
      .toLocaleLowerCase();
    return words.every((word) => text.includes(word));
  });
  const projects = [
    ...new Map(
      found.flatMap((one) => (one.project ? [[one.project.id, one.project.name] as const] : [])),
    ).entries(),
  ];
  const groups: ListGroup[] = [
    {
      id: "yours",
      name: m.settingsRunbooksYours(),
      // A project's runbook carries no source, so a view from before lists it with yours.
      entries: found.filter((one) => one.source !== "builtin" && !one.project).map(entry),
    },
    {
      id: "builtin",
      name: m.settingsRunbooksBuiltIn(),
      entries: found.filter((one) => one.source === "builtin").map(entry),
    },
    ...projects.map(([id, name]) => ({
      id: `project:${id}`,
      name: m.settingsRunbooksFromProjectNamed({ project: name }),
      entries: found.filter((one) => one.project?.id === id).map(entry),
    })),
  ].filter((group) => group.entries.length > 0);

  const usable = books.filter((one) => !one.error && !one.policyBlocked);
  const off = usable.filter((one) => !servesOn(one));
  return (
    <ListPage
      id="runbooks"
      title={m.panelSettingsRunbooks()}
      groups={groups}
      empty={saved.value ? m.settingsRunbooksNoMatch() : undefined}
      find={{
        label: saved.value
          ? m.settingsRunbooksFind({ count: books.length })
          : m.panelSettingsRunbooks(),
        value: find,
        onChange: setFind,
      }}
      status={<SettingError error={saved.error ?? error} surface="runbooks" />}
      open={book ? open : null}
      onOpen={(id) => {
        setFile(null);
        setOpen(id);
      }}
      tree={{
        shown: path,
        onShow: (id, row) => {
          setFile(row === null ? null : { book: id, path: row });
          if (id !== open) setOpen(id);
        },
        onUnfold: (id, unfold) => setUnfolded((was) => (unfold ? id : was === id ? null : was)),
      }}
      entry={
        book && path ? (
          <RunbookFile key={path} id={book.id} name={runbookName(book)} path={path} />
        ) : book ? (
          <OpenRunbook
            key={book.id}
            book={book}
            saving={saved.saving}
            save={saved.save}
            sharing={sharing}
            view={
              !remote && !book.project
                ? {
                    pending: opening === book.id,
                    disabled: opening !== null,
                    onPress: () => void viewFolder(book.id),
                  }
                : null
            }
          />
        ) : null
      }
      overview={
        saved.value
          ? {
              title: m.settingsRunbooksCount({ count: books.length }),
              lines: (
                <>
                  <p>
                    {m.settingsRunbooksOnOff({
                      on: formatNumber(usable.length - off.length),
                      off: formatNumber(off.length),
                    })}{" "}
                    {m.settingsRunbooksAbout()}
                  </p>
                  <MakeYourOwn
                    hasOwn={books.some((one) => one.source !== "builtin" && !one.project)}
                    canOpen={canOpen}
                    remote={remote}
                    computer={computer}
                    pending={opening === "personal"}
                    disabled={opening !== null}
                    shown={remote && personalShown}
                    onPress={() => void viewFolder()}
                  />
                  <CommunityDoor to="community-runbooks" />
                </>
              ),
              sections: [{ title: m.settingsRunbooksOff(), entries: off.map(entry) }],
            }
          : null
      }
    />
  );
}

/** On as it serves: a switch the policy turns off, or a folder it blocks, serves nothing. */
const servesOn = (book: RunbookView) =>
  book.enabled &&
  !book.added?.stopped &&
  !book.policyOff &&
  !book.policyBlocked &&
  !book.project?.policyOff;

function markOf(book: RunbookView): ListMark {
  if (book.error || book.policyBlocked || book.added?.stopped) return "look";
  return servesOn(book) ? "on" : "off";
}

/** One line: the name, with Off at its end while it serves nothing (the captain's ask, INF-489). */
function entryOf(book: RunbookView, branch: ListBranch | undefined): ListEntry {
  const mark = markOf(book);
  return {
    branch,
    id: book.id,
    name: runbookName(book),
    mark,
    quiet: mark === "off",
    end:
      mark === "off" ? (
        <span data-runbook-off="" style={OFF_WORD}>
          {m.settingsRunbooksOff()}
        </span>
      ) : undefined,
    description:
      mark === "look"
        ? (book.error ??
          (book.policyBlocked || !book.added
            ? m.settingsPolicyBlocked()
            : addedStateLine(book.added)))
        : mark === "off"
          ? m.settingsRunbooksOff()
          : undefined,
  };
}

/** A runbook's files under its row, as far as they are read. */
function branchOf(
  book: RunbookView,
  list: FileList,
  unfolded: boolean,
  computer: string,
): ListBranch {
  const name = runbookName(book);
  return {
    unfolded,
    label: filesTitle(computer),
    rows: list.names ? fileTree(list.names) : null,
    note: fileListNote(list),
    foldLabel: m.settingsRunbooksFoldNamed({ name }),
    unfoldLabel: m.settingsRunbooksUnfoldNamed({ name }),
  };
}

const OFF_WORD: CSSProperties = {
  fontFamily: "var(--font-mono)",
  fontSize: "var(--text-xs)",
  color: "var(--fg-2)",
};

/** View opens a read-only copy in a desktop program, so only the first mate's own computer has it. */
type ViewAction = {
  pending: boolean;
  disabled: boolean;
  onPress: () => void;
};

function OpenRunbook({
  book,
  saving,
  save,
  sharing,
  view,
}: {
  book: RunbookView;
  saving: boolean;
  save: (run: () => Promise<RunbookView[]>) => Promise<unknown>;
  sharing: Sharing;
  view: ViewAction | null;
}) {
  const policy = useManagedPolicy();
  const name = runbookName(book);
  const locked = book.policyLocked === true;
  const replacedBy = book.policyReplacedBy;
  const blocked = book.policyBlocked === true;
  const mark = markOf(book);
  const about = useAbout(book);
  const { added } = book;
  const mine = { kind: "runbook" as const, id: book.id };
  const shared = sharing.line(mine);
  const reread = () => window.infinitary.settings.getRunbooks();
  // A first mate's computer from before says nothing of what was added, and removes a blocked one by its row's id.
  const removable = added?.id ?? (blocked ? book.id : undefined);
  const removing = useRemove({ id: removable, name, saving, save });
  const builtIn = book.source === "builtin" ? BUILT_IN_WRITTEN_IN : undefined;
  const panels = book.project ? [] : runbookPanelTitles(book);
  const readBy = about.value
    ? about.value.firstmate && about.value.crew
      ? m.settingsRunbooksReadByBoth()
      : about.value.firstmate
        ? m.settingsRunbooksReadByFirstMate()
        : about.value.crew
          ? m.settingsRunbooksReadByCrew()
          : null
    : null;

  // Where the organization holds the value, the state line under the name
  // says it, and the head carries no control in the switch's place. A runbook
  // Community stopped has Turn back on there instead.
  const held = blocked
    ? m.settingsPolicyBlocked()
    : book.error || book.project
      ? null
      : book.policyOff
        ? m.settingsPolicyOff()
        : locked || replacedBy
          ? book.enabled
            ? m.settingsPolicyLockedOn()
            : m.settingsPolicyOff()
          : null;
  const control =
    book.error || held || added?.stopped ? null : book.project ? (
      <ProjectRunbookSwitch book={book} saving={saving} save={save} />
    ) : (
      <Switch
        aria-label={name}
        checked={book.enabled}
        disabled={saving}
        onChange={(enabled) =>
          void save(() => window.infinitary.settings.setRunbook(book.id, enabled))
        }
      />
    );

  return (
    <div data-setting={`runbook-${book.id}`}>
      <EntryHead
        name={name}
        state={
          <>
            <Mark mark={mark} />
            {held ? (
              <span data-policy-locked-value="">{held}</span>
            ) : book.error ? (
              m.settingsRunbooksUnavailable()
            ) : mark === "on" ? (
              m.settingsRunbooksOn()
            ) : (
              m.settingsRunbooksOff()
            )}
          </>
        }
        actions={
          <>
            {!book.error && <AskAboutThis name={name} />}
            {view && !blocked && !book.error && !book.policyOff && (
              <Button
                size="sm"
                variant="secondary"
                note={RUNBOOK_VIEW_NOTE}
                aria-label={m.settingsRunbooksViewLabel({ name })}
                pending={view.pending}
                disabled={view.disabled}
                onClick={view.onPress}
              >
                {m.settingsRunbooksView()}
              </Button>
            )}
            {book.source === "personal" && sharing.offered && !held && !book.error && (
              <ShareButton item={mine} name={name} sharing={sharing} />
            )}
            {added && (
              <AddedPress
                name={name}
                added={added}
                disabled={saving || removing.asking}
                update={() =>
                  void save(async () => {
                    await updateAdded(added.id);
                    return reread();
                  })
                }
                turnOn={() =>
                  void save(async () => {
                    await window.infinitary.settings.turnAddedOn(added.id);
                    return reread();
                  })
                }
              />
            )}
            {control}
            {removing.control}
          </>
        }
      />
      {removing.question}
      {shared ? <ShareSaid line={shared} /> : null}
      {added ? <AddedLines added={added} /> : null}
      {book.error ? (
        <p data-entry-warn="">{book.error}</p>
      ) : blocked ? (
        <div data-entry-warn="" data-policy-line="">
          {m.settingsRunbooksBlockedPolicy()}
          <PolicyLockedLine policy={policy} policyKey="allowedInstallSources" />
        </div>
      ) : book.policyOff ? (
        <div data-entry-warn="" data-policy-line="">
          {m.settingsRunbooksPersonalPolicy()}
          <PolicyLockedLine policy={policy} policyKey="disablePersonalResources" />
        </div>
      ) : replacedBy ? (
        <p data-entry-warn="" data-policy-line="">
          {m.settingsRunbooksReplacedByPolicy({ name: replacedBy })}
        </p>
      ) : null}
      {policy && locked ? (
        <PolicySourcesLine policyKey="runbooks" sources={lockSetBy(policy, "runbooks", book.id)} />
      ) : null}
      <p data-entry-words="">{runbookDescription(book)}</p>
      {book.project && <ProjectRunbookLines book={book} saving={saving} save={save} />}
      <EntryTree />
      {!book.error && (
        <>
          <EntryFacts
            facts={[
              [m.settingsRunbooksReadBy(), readBy],
              [
                m.settingsRunbooksReadWhen(),
                about.value?.when && <span lang={builtIn}>{about.value.when}</span>,
              ],
              [
                m.settingsRunbooksPanelsTerm(),
                panels.length > 0 && <span data-runbook-panels="">{formatList(panels)}</span>,
              ],
              [
                m.settingsRunbooksSkills(),
                about.value && about.value.skills.length > 0 && formatList(about.value.skills),
              ],
            ]}
          />
          {about.failed ? (
            <p data-runbook-guide-failed="" data-entry-words="">
              {m.settingsRunbooksGuideFailed()}
            </p>
          ) : (
            about.value?.guide && (
              <>
                <h3>{m.settingsRunbooksGuide()}</h3>
                <div data-runbook-guide="" lang={builtIn} dir="auto" style={DRAWN}>
                  <FileMarkdown source={about.value.guide} />
                </div>
              </>
            )
          )}
        </>
      )}
    </div>
  );
}

/** What the open runbook's folder says of it, read as it opens. */
function useAbout(book: RunbookView): { value: RunbookAbout | null; failed: boolean } {
  const [about, setAbout] = useState<{ value: RunbookAbout | null; failed: boolean }>({
    value: null,
    failed: false,
  });
  const readable = !book.error;
  useEffect(() => {
    if (!readable) return;
    let current = true;
    window.infinitary.settings.runbookAbout(book.id).then(
      (value) => {
        if (current) setAbout({ value, failed: false });
      },
      () => {
        if (current) setAbout({ value: null, failed: true });
      },
    );
    return () => {
      current = false;
    };
  }, [book.id, readable]);
  return about;
}

/**
 * Remove, on a runbook added from elsewhere (docs/personal-panels.md,
 * "Updates and withdrawals"), which asks once. The question sits under the
 * entry's head, as a sentence there would squeeze the name to a column of
 * letters.
 */
function useRemove({
  id,
  name,
  saving,
  save,
}: {
  /** What Remove takes away; undefined on a runbook that offers none. */
  id: string | undefined;
  name: string;
  saving: boolean;
  save: (run: () => Promise<RunbookView[]>) => Promise<unknown>;
}) {
  const [asking, setAsking] = useState(false);
  const ask = useRef<HTMLDivElement>(null);
  const remove = useRef<HTMLButtonElement>(null);
  const answered = useRef(false);
  // The question takes focus as it opens, on its Remove, and gives it back to
  // Remove when it closes with the runbook kept.
  useEffect(() => {
    if (asking)
      ask.current?.querySelector<HTMLButtonElement>("[data-runbook-remove-confirm]")?.focus();
    else if (answered.current) remove.current?.focus();
    answered.current = false;
  }, [asking]);
  if (id === undefined) return { asking: false, control: null, question: null };
  return {
    asking,
    control: asking ? null : (
      <Button
        ref={remove}
        size="sm"
        variant="secondary"
        data-runbook-remove={id}
        aria-label={m.settingsRunbooksRemoveNamed({ name })}
        disabled={saving}
        onClick={() => setAsking(true)}
      >
        {m.settingsRunbooksRemoveConfirm()}
      </Button>
    ),
    question: asking ? (
      <div ref={ask}>
        <RemoveAsk
          name={name}
          question={m.settingsRunbooksRemoveAsk({ name })}
          saving={saving}
          remove={() =>
            void save(() => window.infinitary.settings.removeRunbook(id)).finally(() =>
              setAsking(false),
            )
          }
          keep={() => {
            answered.current = true;
            setAsking(false);
          }}
        />
      </div>
    ) : null,
  };
}

/** How to make a runbook of your own, and the folder they live in. */
function MakeYourOwn({
  hasOwn,
  canOpen,
  remote,
  computer,
  pending,
  disabled,
  shown,
  onPress,
}: {
  hasOwn: boolean;
  canOpen: boolean;
  remote: boolean;
  computer: string;
  pending: boolean;
  disabled: boolean;
  shown: boolean;
  onPress: () => void;
}) {
  const folderKeys = useCommandKeys("runbooks.open-folder");
  return (
    <div data-setting="runbooks-folder" data-runbooks-make="">
      <h3>{m.settingsRunbooksMakeYourOwn()}</h3>
      {!hasOwn && <p>{m.settingsRunbooksYoursEmpty()}</p>}
      <p>{m.settingsRunbooksAsk()}</p>
      <div data-runbooks-examples="" style={{ marginBlock: "var(--space-2)" }}>
        {runbookExamples().map((example) => (
          <p key={example}>“{example}”</p>
        ))}
      </div>
      <p>
        {remote
          ? canOpen
            ? m.settingsRunbooksFilesOn({ computer })
            : m.settingsRunbooksFolderRemote({ computer })
          : m.settingsRunbooksFolderHere()}
      </p>
      {canOpen && (
        <Button
          data-runbooks-open-folder
          variant="secondary"
          size="sm"
          {...folderKeys}
          pending={pending}
          disabled={disabled}
          aria-expanded={remote ? shown : undefined}
          onClick={onPress}
          style={{ marginTop: "var(--space-3)" }}
        >
          {shown ? m.settingsRunbooksFilesClose() : m.settingsRunbooksOpenFolder()}
        </Button>
      )}
      {shown && <PersonalFiles computer={computer} />}
    </div>
  );
}
