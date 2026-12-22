import * as m from "@shared/i18n/messages.generated";
import { KEPT_ITEM_PREFIX } from "@shared/keptJobs";
import type { Program, ProgramsReading, ProgramsView } from "@shared/programs";
import { useEffect, useState } from "react";
import { useShellStore } from "../app/store";
import { Button } from "../design";
import { useMinute } from "../design/core/useMinute";
import { settingsPlaceState } from "../plugins/point/settingsPlace";
import {
  AskAboutThis,
  EntryFacts,
  EntryHead,
  type ListEntry,
  type ListMark,
  type ListOverview,
  ListPage,
  Mark,
  useOpenEntry,
} from "./ListPage";
import {
  ageWords,
  capitalized,
  nextToRun,
  partsWords,
  programState,
  programsShown,
  programTime,
  reasonFittings,
  scheduleFittings,
} from "./programsWords";
import { useReportOpenItem } from "./reportOnScreen";

type Computer = ProgramsReading["computers"][number];

/** A computer that could not be read opens as a program does, under an id no program has. */
const computerId = (computer: Computer) => `computer:${computer.id}`;

/**
 * Settings → Programs (docs/programs-list.md): every program the installed
 * list found on the person's computers, read only. The last reading shows at
 * once and a fresh one replaces it whole, since a read asks every computer
 * and takes seconds; a read that fails leaves the last one up with its age.
 */
export function ProgramsTab() {
  const [view, setView] = useState<ProgramsView | null>(null);
  const [reading, setReading] = useState(true);
  const [pressed, setPressed] = useState(false);
  const [find, setFind] = useState("");
  const [open, setOpen] = useOpenEntry("jobs-and-programs");

  const read = async () => {
    setReading(true);
    try {
      setView(await window.infinitary.programs.list("fresh"));
    } catch {
      setView((last) => ({
        installed: true,
        reading: last?.reading ?? null,
        failedAt: Date.now(),
      }));
    } finally {
      setReading(false);
      setPressed(false);
    }
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: one read as the section opens; Refresh asks for the rest
  useEffect(() => {
    let fresh = false;
    void window.infinitary.programs
      .list("held")
      .then((held) => {
        if (!fresh) setView(held);
      })
      // The fresh read beside it says what went wrong.
      .catch(() => {});
    void read().finally(() => {
      fresh = true;
    });
  }, []);

  const list = view?.reading ?? null;
  const shown = list && programsShown(list, find);
  const program = list?.programs.find((one) => one.id === open);
  const computer = list?.computers.find((one) => one.error && computerId(one) === open);
  useReportOpenItem("jobs-and-programs", program ? { id: program.id, title: program.name } : null);

  const look: ListEntry[] = shown
    ? [
        ...shown.unread.map((one) => ({
          id: computerId(one),
          name: one.name,
          mark: "look" as const,
          line: {
            wordings: [
              m.settingsProgramsComputerUnread({ why: one.error ?? "" }),
              lastReadWords(one),
            ],
            look: true,
          },
        })),
        ...shown.look.map((one) => ({
          id: one.id,
          name: one.name,
          mark: "look" as const,
          line: { wordings: reasonFittings(one), look: true },
        })),
      ]
    : [];
  const groups = [
    ...(look.length > 0
      ? [{ id: "to-look-at", name: m.settingsProgramsToLookAt(), entries: look }]
      : []),
    ...(shown?.groups ?? []).map((group) => ({
      id: `group:${group.id}`,
      name: group.name,
      entries: group.programs.map((one) => ({
        id: one.id,
        name: one.name,
        mark: markOf(one),
        line: { wordings: scheduleFittings(one) },
      })),
    })),
  ];

  return (
    <ListPage
      id="jobs-and-programs"
      title={m.panelSettingsPrograms()}
      groups={groups}
      empty={
        list
          ? find.trim()
            ? m.settingsProgramsNoMatch()
            : m.settingsProgramsNoneListed()
          : undefined
      }
      find={{
        // No count stands in for one that is not known yet.
        label: list ? m.settingsProgramsFind({ count: list.count }) : m.panelSettingsPrograms(),
        value: find,
        onChange: setFind,
      }}
      action={{
        label: m.settingsProgramsRefresh(),
        note: reading ? m.settingsProgramsReading() : undefined,
        icon: <RefreshGlyph />,
        busy: reading,
        onPress: () => {
          setPressed(true);
          if (!reading) void read();
        },
      }}
      status={
        !reading && view?.failedAt != null ? (
          <span data-programs-failed="">
            {m.settingsProgramsFailed({ time: programTime(view.failedAt / 1000) })}
          </span>
        ) : null
      }
      held={pressed && reading}
      open={open}
      onOpen={setOpen}
      entry={
        list && program ? (
          <OpenProgram program={program} reading={list} />
        ) : computer ? (
          <>
            <EntryHead
              name={computer.name}
              state={
                <>
                  <Mark mark="look" />
                  {lastReadWords(computer)}
                </>
              }
              actions={<AskAboutThis name={computer.name} />}
            />
            <p data-entry-warn="">
              {m.settingsProgramsComputerUnread({ why: computer.error ?? "" })}
            </p>
          </>
        ) : null
      }
      overview={
        list ? overviewOf(list) : reading ? null : { title: m.settingsProgramsNotReadYet() }
      }
    />
  );
}

const lastReadWords = (computer: Computer) =>
  computer.last_read === null
    ? m.settingsProgramsNeverRead()
    : m.settingsProgramsLastSeen({ time: programTime(computer.last_read) });

function markOf(program: Program): ListMark {
  if (program.problems.length > 0) return "look";
  return program.running && program.last_seen === null ? "on" : "off";
}

function overviewOf(reading: ProgramsReading): ListOverview {
  const uncovered = reading.computers.flatMap(({ name, cannot_read }) =>
    cannot_read ? [[name, cannot_read] as [string, string]] : [],
  );
  return {
    title: m.settingsProgramsCount({ count: reading.count }),
    lines: <ReadLine reading={reading} />,
    sections: [
      {
        title: m.settingsProgramsNextToRun(),
        entries: nextToRun(reading, Date.now()).map(({ program, line }) => ({
          id: program.id,
          name: program.name,
          mark: markOf(program),
          line: { wordings: [line] },
        })),
      },
    ],
    more: uncovered.length > 0 && <EntryFacts facts={uncovered} />,
  };
}

/** On how many computers, and how old what is up is. */
function ReadLine({ reading }: { reading: ProgramsReading }) {
  const now = useMinute();
  const at = reading.read_at * 1000;
  return (
    <>
      <p data-programs-read="">
        {[
          m.settingsProgramsOnComputers({ count: reading.computers.length }),
          // A reading newer than the last minute's tick is not from the future.
          m.settingsProgramsLastRead({ age: ageWords(at, Math.max(now, at)) }),
        ].join(" ")}
      </p>
      {reading.to_look_at === 0 && <p>{capitalized(m.settingsProgramsNothingToLookAt())}</p>}
    </>
  );
}

function OpenProgram({ program, reading }: { program: Program; reading: ProgramsReading }) {
  const time = (at: number | null) => (at === null ? null : programTime(at));
  const state = [
    programState(program),
    program.schedule,
    reading.computers.find((one) => one.id === program.computer)?.name,
  ];
  return (
    <>
      <EntryHead
        name={program.name}
        state={
          <>
            <Mark mark={markOf(program)} />
            {capitalized(state.filter(Boolean).join(" · "))}
          </>
        }
        actions={<AskAboutThis name={program.name} />}
      />
      {program.problems.length > 0 && (
        <p data-entry-warn="">{program.problems.map(capitalized).join(" · ")}</p>
      )}
      {program.purpose && <p data-entry-words="">{program.purpose}</p>}
      <EntryFacts
        facts={[
          [m.settingsProgramsProject(), program.project],
          [m.settingsProgramsCommand(), program.command, "mono"],
          [m.settingsProgramsLastRun(), time(program.last_run)],
          [m.settingsProgramsNextRun(), time(program.next_run)],
          [m.settingsProgramsResult(), program.result],
          [m.settingsProgramsParts(), partsWords(program, reading)],
          [m.settingsProgramsLog(), program.log, "mono"],
          [m.settingsProgramsStop(), program.stop, "mono"],
          [
            m.settingsAutomationKeptTitle(),
            program.kept_job && (
              <Button
                variant="secondary"
                size="sm"
                data-program-kept=""
                onClick={() =>
                  useShellStore.setState(
                    settingsPlaceState({
                      section: "automation",
                      item: `${KEPT_ITEM_PREFIX}${program.kept_job}`,
                    }),
                  )
                }
              >
                {m.settingsProgramsShowKept()}
              </Button>
            ),
          ],
        ]}
      />
    </>
  );
}

function RefreshGlyph() {
  return (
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
      <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
      <path d="M21 3v5h-5" />
    </svg>
  );
}
