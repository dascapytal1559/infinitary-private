import { FACT_GAP } from "@shared/factGap";
import type { ForkFeatureArea } from "@shared/forkFeatures";
import { formatNumber } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import type { Program, ProgramsReading, ProgramsView } from "@shared/programs";
import type { PhoneFact, PhoneListGroup } from "./phonePages";
import {
  ageWords,
  capitalized,
  holdsEveryWord,
  partsWords,
  programState,
  programsShown,
  programTime,
  reasonFittings,
  scheduleFittings,
} from "./programsWords";

// The pages only this fork has (FORK.md): Settings → Programs and Features on the phone.

/** What a row's mark says beside its words: something to look at, running, or neither. */
export type PhoneProgramMark = "warn" | "ok" | "ring";

export type PhoneProgramRow = {
  id: string;
  name: string;
  mark: PhoneProgramMark;
  /** The second line, longest wording first: the row shows the first that fits. */
  lines: string[];
};

/** Settings → Programs: the installed list's reading, what there is to look at first. */
export type PhonePrograms = {
  /** The Settings row's line. */
  summary: string;
  /** The Find field's own words, with how many programs it looks through; null before a reading. */
  find: string | null;
  refresh: string;
  /** How old the reading is, after what became of a newer one; empty when there is nothing to say. */
  status: string;
  groups: { id: string; label: string; count: string; rows: PhoneProgramRow[]; note?: string }[];
  /** What stands in the list's place: nothing listed, or nothing found. */
  empty?: string;
};

export type ProgramsInput = {
  view: ProgramsView;
  find: string;
  home: string;
  now: number;
  /** A newer reading is on its way. */
  reading: boolean;
  away: boolean;
  /** When the phone's own ask for a newer reading failed, in milliseconds. */
  askFailedAt: number | null;
};

const programMark = (program: Program): PhoneProgramMark =>
  program.problems.length > 0
    ? "warn"
    : program.running && program.last_seen === null
      ? "ok"
      : "ring";

/** A computer that could not be read opens as a program does, under an id no program has. */
const COMPUTER_ID = "computer:";

const lastSeenWords = (computer: ProgramsReading["computers"][number]) =>
  computer.last_read === null
    ? m.settingsProgramsNeverRead()
    : m.settingsProgramsLastSeen({ time: programTime(computer.last_read) });

function programsStatus({ view, home, now, reading, away, askFailedAt }: ProgramsInput): string {
  const at = view.reading ? view.reading.read_at * 1000 : null;
  const age = at === null ? null : m.settingsProgramsLastRead({ age: ageWords(at, now) });
  if (away)
    return [m.taskStatusComputerOutOfReach({ computer: home }), age].filter(Boolean).join(FACT_GAP);
  const failedAt = Math.max(view.failedAt ?? 0, askFailedAt ?? 0);
  const newer = reading
    ? m.settingsProgramsReading()
    : failedAt
      ? m.settingsProgramsFailed({ time: programTime(failedAt / 1000) })
      : null;
  return [newer, age].filter(Boolean).join(" ");
}

export function programsPage(input: ProgramsInput): PhonePrograms {
  const { view, find } = input;
  const list = view.reading;
  const page = {
    refresh: m.settingsProgramsRefresh(),
    status: programsStatus(input),
  };
  if (!list) return { ...page, summary: m.settingsProgramsNotReadYet(), find: null, groups: [] };
  const { unread, look, groups } = programsShown(list, find);
  const row = (program: Program): PhoneProgramRow => ({
    id: program.id,
    name: program.name,
    mark: programMark(program),
    lines: program.problems.length > 0 ? reasonFittings(program) : scheduleFittings(program),
  });
  const toLookAt: PhoneProgramRow[] = [
    ...unread.map((computer) => ({
      id: `${COMPUTER_ID}${computer.id}`,
      name: computer.name,
      mark: "warn" as const,
      lines: [
        m.settingsProgramsComputerUnread({ why: computer.error ?? "" }),
        m.settingsProgramsComputerNotRead(),
      ],
    })),
    ...look.map(row),
  ];
  const shown = [
    ...(toLookAt.length > 0
      ? [{ id: "to-look-at", label: m.settingsProgramsToLookAt(), rows: toLookAt }]
      : []),
    ...groups.map((group) => ({
      id: `group:${group.id}`,
      label: group.name,
      rows: group.programs.map(row),
      ...(group.cannotRead ? { note: group.cannotRead } : {}),
    })),
  ];
  return {
    ...page,
    summary: [
      formatNumber(list.count),
      list.to_look_at > 0
        ? m.settingsProgramsToLookAtCount({ count: list.to_look_at })
        : m.settingsProgramsNothingToLookAt(),
    ].join(FACT_GAP),
    find: m.settingsProgramsFind({ count: list.count }),
    groups: shown.map((group) => ({ ...group, count: formatNumber(group.rows.length) })),
    ...(shown.length > 0
      ? {}
      : { empty: find.trim() ? m.settingsProgramsNoMatch() : m.settingsProgramsNoneListed() }),
  };
}

/** One program, or one computer that could not be read, on its own page. */
export type PhoneProgram = {
  id: string;
  title: string;
  mark: PhoneProgramMark;
  /** What it is doing, when it runs and on which computer. */
  state: string;
  /** Why it is one to look at, each reason whole. */
  reasons: string[];
  facts: PhoneFact[];
  /** Ask about this, and the words it starts in the message box. */
  ask: { label: string; draft: string };
};

/** Null once the reading no longer names it. */
export function programPage(input: { view: ProgramsView; id: string }): {
  program: PhoneProgram | null;
} {
  const { id } = input;
  const list = input.view.reading;
  const ask = (name: string) => ({
    label: m.settingsProgramsAsk(),
    draft: m.settingsProgramsAbout({ name }),
  });
  const computer = list?.computers.find((one) => one.error && `${COMPUTER_ID}${one.id}` === id);
  if (computer) {
    return {
      program: {
        id,
        title: computer.name,
        mark: "warn",
        state: lastSeenWords(computer),
        reasons: [m.settingsProgramsComputerUnread({ why: computer.error ?? "" })],
        facts: [],
        ask: ask(computer.name),
      },
    };
  }
  const program = list?.programs.find((one) => one.id === id);
  if (!list || !program) return { program: null };
  const time = (at: number | null) => (at === null ? null : programTime(at));
  const parts = partsWords(program, list);
  const facts: [term: string, value: string | null, more?: Partial<PhoneFact>][] = [
    [m.settingsProgramsPurpose(), program.purpose],
    [m.settingsProgramsCommand(), program.command, { mono: true }],
    [m.settingsProgramsLastRun(), time(program.last_run)],
    [m.settingsProgramsNextRun(), time(program.next_run)],
    [m.settingsProgramsResult(), program.result],
    [m.settingsProgramsParts(), parts, { lines: parts.split("\n") }],
    [m.settingsProgramsLog(), program.log, { mono: true }],
    [m.settingsProgramsStop(), program.stop, { mono: true }],
  ];
  return {
    program: {
      id,
      title: program.name,
      mark: programMark(program),
      state: capitalized(
        [
          programState(program),
          program.schedule,
          list.computers.find((one) => one.id === program.computer)?.name,
        ]
          .filter(Boolean)
          .join(FACT_GAP),
      ),
      reasons: program.problems.map(capitalized),
      facts: facts.flatMap(([term, value, more]) => (value ? [{ term, value, ...more }] : [])),
      ask: ask(program.name),
    },
  };
}

/**
 * Settings → Features as the computer answered it. A computer from before a
 * feature's id and why were sent answers neither, and one from before its
 * stars were sent answers no `starred`.
 */
type FeatureAreas = (Omit<ForkFeatureArea, "features"> & {
  features: (Pick<ForkFeatureArea["features"][number], "name" | "summary"> &
    Partial<Pick<ForkFeatureArea["features"][number], "id" | "why" | "starred">>)[];
})[];

/**
 * A feature's row: its name alone on one line, and the computer's star at its
 * end. Its id is its name where the computer sent none.
 */
export type PhoneFeatureRow = { id: string; name: string; starred?: true };

export type PhoneFeatures = {
  /** The Find field's words, with how many features it looks through. */
  find: string;
  /** The features Find holds, by area as the computer ordered them; the superseded area last and `quiet`. */
  listed: (PhoneListGroup<PhoneFeatureRow> & { quiet: boolean })[];
  noMatch?: string;
};

/** FORK.md is written in English whatever language the phone speaks, so its words are matched and shown as written. */
export function featuresPage(input: { areas: FeatureAreas; find: string }): PhoneFeatures {
  const { areas, find } = input;
  const count = areas.reduce((sum, area) => sum + area.features.length, 0);
  const listed = areas.flatMap((area) => {
    const rows = area.features
      .filter((feature) => holdsEveryWord(find, feature.name, feature.summary, feature.why))
      .map((feature) => ({
        id: feature.id ?? feature.name,
        name: feature.name,
        ...(feature.starred ? { starred: true as const } : {}),
      }));
    return rows.length > 0
      ? [
          {
            id: area.area,
            label: area.area,
            count: formatNumber(rows.length),
            rows,
            quiet: area.superseded,
          },
        ]
      : [];
  });
  return {
    find: m.settingsForkFind({ count }),
    listed,
    ...(count > 0 && listed.length === 0 ? { noMatch: m.settingsForkNoMatch() } : {}),
  };
}

/** One feature on its own page: its area, what it does and why the fork has it. */
export type PhoneFeature = {
  id: string;
  /** The id a message names it by (`fork`'s item, docs/composer.md); none from a computer that sent no id. */
  item?: string;
  title: string;
  state: string;
  words: string;
  why?: { title: string; words: string };
  ask: { label: string; draft: string };
  /** Whether the computer stars it; none from a computer that sends no stars, which offers no star to press. */
  starred?: boolean;
};

/** Null once the computer's list no longer names it. */
export function featurePage(input: { areas: FeatureAreas; id: string }): {
  feature: PhoneFeature | null;
} {
  for (const area of input.areas) {
    const feature = area.features.find((one) => (one.id ?? one.name) === input.id);
    if (!feature) continue;
    return {
      feature: {
        id: input.id,
        ...(feature.id ? { item: feature.id } : {}),
        title: feature.name,
        state: area.area,
        words: feature.summary,
        ...(feature.why
          ? {
              why: {
                title: area.superseded ? m.settingsForkUpstreamBuilt() : m.cardHeadingWhy(),
                words: feature.why,
              },
            }
          : {}),
        ask: {
          label: m.settingsListAskAboutThis(),
          draft: m.settingsProgramsAbout({ name: feature.name }),
        },
        ...(feature.starred === undefined ? {} : { starred: feature.starred }),
      },
    };
  }
  return { feature: null };
}
