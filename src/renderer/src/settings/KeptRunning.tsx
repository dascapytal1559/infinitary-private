import { formatDateTime } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { KEPT_ITEM_PREFIX, type KeptJobsView, type KeptJobView } from "@shared/keptJobs";
import { useEffect, useRef, useState } from "react";
import { KeyedText } from "../cards/TaskKey";
import { Button } from "../design";
import { focusWithRing } from "../design/focus";
import { appReadExecutor } from "../plugins/reads/appExecutor";
import { AskAboutThis, EntryHead, type ListEntry, type ListMark, Mark } from "./ListPage";
import { SettingError } from "./settingRows";
import { allSaid } from "./settingSave";
import { useSettingSave } from "./useSettingSave";

/**
 * Kept running, the last group on Settings → Automation's list
 * (docs/leftover-programs.md, "Kept running"; INF-4381's approved plan, piece
 * 2): each job the captain asked a crewmate to keep running past its task's
 * close, by its label, the computer it runs on, the account it runs as and
 * the task that set it up. Its open entry's Check runs the job's own check
 * there; Remove asks once - its button turns into Remove for good, which
 * takes the keyboard - then runs the job's remove there, through the
 * catalog's `kept-job-remove`. A remove that did not finish keeps the job
 * listed with how it went, with Forget beside it, which takes the job off the
 * list without running anything and says the job may still run on that
 * computer. The group shows only while a job is kept.
 */

/** A Settings item the Automation panel opens a kept job's row with (`point.openSettings`). */
export { KEPT_ITEM_PREFIX };

const WHEN: Intl.DateTimeFormatOptions = {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
};

/** A job's mark by its last check: one that did not run, or would not go, is to look at. */
function keptMark(job: KeptJobView): ListMark {
  if (job.removeFailed || job.checked?.outcome === "not-running") return "look";
  return job.checked?.outcome === "running" ? "on" : "off";
}

const keptFromWords = (job: KeptJobView) =>
  m.settingsAutomationKeptFrom({
    computer: job.computerName,
    account: job.account,
    key: job.key || job.task,
  });

/** A kept job's row: how its remove or its last check went, else where it runs. */
export function keptEntry(job: KeptJobView): ListEntry {
  const removeFailed = keptRemoveWords(job);
  return {
    id: `${KEPT_ITEM_PREFIX}${job.id}`,
    name: job.label,
    mark: keptMark(job),
    line: removeFailed
      ? { wordings: [removeFailed], look: true }
      : { wordings: [keptCheckWords(job) ?? keptFromWords(job)] },
  };
}

export function keptCheckWords(job: KeptJobView): string | null {
  if (!job.checked) return null;
  const time = formatDateTime(job.checked.at, WHEN);
  switch (job.checked.outcome) {
    case "running":
      return m.settingsAutomationKeptRunning({ time });
    case "not-running":
      return m.settingsAutomationKeptNotRunning({ time });
    case "timed-out":
      return m.settingsAutomationKeptCheckUnfinished({ time });
    case "unreachable":
      return m.settingsAutomationKeptOutOfReach({ computer: job.computerName, time });
  }
}

export function keptRemoveWords(job: KeptJobView): string | null {
  if (!job.removeFailed) return null;
  const time = formatDateTime(job.removeFailed.at, WHEN);
  return job.removeFailed.outcome === "unreachable"
    ? m.settingsAutomationKeptOutOfReach({ computer: job.computerName, time })
    : m.settingsAutomationKeptRemoveUnfinished({ time });
}

const without = (id: string) => (view: KeptJobsView) => ({
  ...view,
  jobs: view.jobs.filter((job) => job.id !== id),
});

/** The kept jobs as last read, and what the open entry does to them. */
export function useKeptJobs() {
  const saved = useSettingSave<KeptJobsView>(() => window.infinitary.automation.kept());
  const { apply, refresh } = saved;
  // An answered check or remove carries its one job, which goes into the list as the home last said it:
  // the next queued one is sent before React draws the answer to this one.
  const home = useRef<KeptJobsView>({ jobs: [] });
  home.current = saved.saved ?? { jobs: [] };
  const [unreadable, setUnreadable] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);

  useEffect(
    () =>
      appReadExecutor().subscribe(
        "automation.kept",
        {},
        {
          onValue: (value) => {
            setUnreadable(false);
            apply(value as KeptJobsView);
          },
          // Unreadable is not empty: the jobs as last read stay.
          onError: () => setUnreadable(true),
        },
      ),
    [apply],
  );

  /** What only the job's own computer can say: the buttons it was asked with wait, and no other job's. */
  const ask = async (at: string, write: () => Promise<KeptJobsView>) => {
    const answered = async () => {
      home.current = await write();
      return home.current;
    };
    if (await saved.save(answered, undefined, at)) void refresh();
  };
  const withJob = (job: KeptJobView): KeptJobsView => ({
    ...home.current,
    jobs: home.current.jobs.map((entry) => (entry.id === job.id ? job : entry)),
  });
  return {
    jobs: saved.value?.jobs ?? null,
    unreadable,
    confirming,
    setConfirming,
    checking: ({ id }: KeptJobView) => saved.working?.includes(`check:${id}`) === true,
    removing: ({ id }: KeptJobView) => saved.working?.includes(`remove:${id}`) === true,
    refused: ({ id }: KeptJobView) =>
      allSaid(...["check", "remove", "forget"].map((press) => saved.errors?.[`${press}:${id}`])),
    check: ({ id }: KeptJobView) =>
      ask(`check:${id}`, async () => withJob(await window.infinitary.automation.checkKept(id))),
    remove: ({ id }: KeptJobView) => {
      setConfirming(null);
      return ask(`remove:${id}`, async () => {
        const { removed, job } = await window.infinitary.automation.removeKept(id);
        if (removed) return without(id)(home.current);
        return job ? withJob(job) : home.current;
      });
    },
    forget: ({ id }: KeptJobView) =>
      saved.send(() => window.infinitary.automation.forgetKept(id), without(id), `forget:${id}`),
  };
}

export type KeptJobs = ReturnType<typeof useKeptJobs>;

/** One kept job, open: where it runs, its last check, and Check, Remove and Forget. */
export function KeptJobEntry({ job, kept }: { job: KeptJobView; kept: KeptJobs }) {
  const entry = useRef<HTMLDivElement>(null);
  const checked = keptCheckWords(job);
  const removeFailed = keptRemoveWords(job);
  const asking = kept.confirming === job.id;
  const removing = kept.removing(job);

  // Remove asks once: Remove for good takes the keyboard.
  useEffect(() => {
    if (!asking) return;
    const button = entry.current?.querySelector<HTMLElement>("[data-kept-remove-for-good]");
    if (button) focusWithRing(button);
  }, [asking]);

  return (
    <div ref={entry} data-kept-job={job.id}>
      <EntryHead
        name={job.label}
        state={
          <>
            <Mark mark={keptMark(job)} />
            {checked ? (
              <span data-kept-checked={job.checked?.outcome}>{checked}</span>
            ) : (
              m.settingsAutomationKeptTitle()
            )}
          </>
        }
        actions={
          <>
            <AskAboutThis name={job.label} />
            <Button
              type="button"
              variant="secondary"
              disabled={removing}
              pending={kept.checking(job)}
              onClick={() => void kept.check(job)}
              data-kept-check=""
            >
              {m.settingsAutomationKeptCheck()}
            </Button>
            {asking ? (
              <Button
                type="button"
                variant="danger"
                onClick={() => void kept.remove(job)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    event.stopPropagation();
                    kept.setConfirming(null);
                  }
                }}
                onBlur={() => kept.setConfirming((id) => (id === job.id ? null : id))}
                data-kept-remove-for-good=""
              >
                {m.settingsAutomationKeptRemoveForGood()}
              </Button>
            ) : (
              <Button
                type="button"
                variant="ghost"
                pending={removing}
                onClick={() => kept.setConfirming(job.id)}
                data-kept-remove=""
              >
                {m.settingsAutomationKeptRemove()}
              </Button>
            )}
          </>
        }
      />
      <SettingError error={kept.refused(job)} />
      {asking && (
        <p data-entry-words="">
          {m.settingsAutomationKeptRemoveAsk({ computer: job.computerName })}
        </p>
      )}
      {removeFailed && (
        <div data-entry-warn="">
          <span data-kept-remove-failed={job.removeFailed?.outcome}>{removeFailed}</span>
          {!asking && (
            <div style={{ marginTop: "var(--space-1)", marginInlineStart: -12 }}>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={removing}
                onClick={() => void kept.forget(job)}
                data-kept-forget=""
              >
                {m.settingsAutomationKeptForget({ computer: job.computerName })}
              </Button>
            </div>
          )}
        </div>
      )}
      <p data-entry-words="">
        <KeyedText text={keptFromWords(job)} />
      </p>
      <p data-entry-words="" style={{ color: "var(--fg-2)" }}>
        {m.settingsAutomationKeptDescription()}
      </p>
    </div>
  );
}
