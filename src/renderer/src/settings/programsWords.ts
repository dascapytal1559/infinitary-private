import { FACT_GAP } from "@shared/factGap";
import { formatDateTime, formatTime } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import type { Program, ProgramsReading } from "@shared/programs";

const WHEN: Intl.DateTimeFormatOptions = {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
};

const HOUR: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };

/** A time of the list's, which counts in seconds. */
export const programTime = (seconds: number) => formatDateTime(seconds * 1000, WHEN);

/** How long ago, in the record's words for an age; both times in milliseconds. */
export function ageWords(at: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - at) / 60_000));
  if (minutes < 1) return m.recordAgeJustNow();
  if (minutes < 60) return m.recordAgeMinutes({ count: minutes });
  const hours = Math.floor(minutes / 60);
  return hours < 24
    ? m.recordAgeHours({ count: hours })
    : m.recordAgeDays({ count: Math.floor(hours / 24) });
}

/** Only the first letter: a reason or a schedule may hold a name in capitals. */
export const capitalized = (words: string) => words.charAt(0).toLocaleUpperCase() + words.slice(1);

/** Not running, with nothing on its way that will start it. */
const idle = (program: Program) =>
  program.running === false && program.next_run === null && program.kind !== "event";

/** A program's state as its own page says it; null where neither the list nor the home tells. */
export function programState(program: Program): string | null {
  if (program.last_seen !== null)
    return m.settingsProgramsLastSeen({ time: programTime(program.last_seen) });
  if (program.running == null) return null;
  if (program.running) return m.settingsProgramsRunning();
  if (idle(program)) return m.settingsProgramsNotRunning();
  return program.next_run === null
    ? m.settingsProgramsWaitsForEvent()
    : m.settingsProgramsWaitsForRun();
}

/**
 * A line in the wordings a row may give it, longest first: whole, then its
 * first part with "and more", then its first part. A row takes the first that
 * fits, so only the last is ever cut.
 */
export const fittings = (whole: string, first: string): string[] =>
  whole === first ? [whole] : [whole, m.settingsProgramsAndMore({ first }), first];

/** What is wrong with a program to look at, by whole reasons: part of one can say the opposite. */
export function reasonFittings(program: Program): string[] {
  const reasons = program.problems.map(capitalized);
  return fittings(reasons.join(FACT_GAP), reasons[0] ?? "");
}

/** When a program runs, led by its state only where the schedule does not already imply it. */
export function scheduleFittings(program: Program): string[] {
  const state =
    program.last_seen !== null || program.running || idle(program) ? programState(program) : null;
  const lead = (schedule: string) =>
    state ? [state, schedule].filter(Boolean).join(FACT_GAP) : capitalized(schedule);
  const [first = ""] = program.schedule.split(/[;,]/);
  return fittings(lead(program.schedule), lead(first.trim()));
}

const NEXT_SHOWN = 5;

/** The programs that run soonest after `now`, in milliseconds, each with when: the hour alone today. */
export function nextToRun(
  reading: ProgramsReading,
  now: number,
): { program: Program; line: string }[] {
  const today = new Date(now).toDateString();
  return reading.programs
    .flatMap((program) =>
      program.next_run !== null && program.next_run * 1000 > now
        ? [{ program, at: program.next_run * 1000 }]
        : [],
    )
    .sort((a, b) => a.at - b.at)
    .slice(0, NEXT_SHOWN)
    .map(({ program, at }) => ({
      program,
      line: [
        new Date(at).toDateString() === today ? formatTime(at, HOUR) : programTime(at / 1000),
        program.schedule,
      ]
        .filter(Boolean)
        .join(FACT_GAP),
    }));
}

export type ProgramGroup = { id: string; name: string; programs: Program[]; cannotRead?: string };

/** Whether the texts hold every word of a list's Find, whatever their case; an empty Find holds all. */
export function holdsEveryWord(find: string, ...texts: (string | null | undefined)[]): boolean {
  const words = find.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const text = texts.join("\n").toLocaleLowerCase();
  return words.every((word) => text.includes(word));
}

/**
 * The reading as the section draws it: what there is to look at first, then
 * each computer's other programs, so a program stands in one place. With
 * words in the filter, only the programs that hold every one of them.
 */
export function programsShown(
  reading: ProgramsReading,
  filter: string,
): { unread: ProgramsReading["computers"]; look: Program[]; groups: ProgramGroup[] } {
  const computers = new Map(reading.computers.map((computer) => [computer.id, computer]));
  const holds = (...texts: (string | null | undefined)[]) => holdsEveryWord(filter, ...texts);
  const byId = new Map(
    reading.programs
      .filter((program) =>
        holds(
          program.name,
          program.purpose,
          program.project,
          program.schedule,
          program.command,
          computers.get(program.computer ?? "")?.name,
        ),
      )
      .map((program) => [program.id, program]),
  );
  const inGroups = reading.groups.map((group) => ({
    group,
    programs: group.programs.flatMap((id) => byId.get(id) ?? []),
  }));
  return {
    unread: reading.computers.filter((computer) => computer.error && holds(computer.name)),
    look: inGroups.flatMap(({ programs }) => programs.filter((p) => p.problems.length > 0)),
    groups: inGroups
      .map(({ group, programs }) => ({
        id: group.id,
        name: group.name,
        programs: programs.filter((program) => program.problems.length === 0),
        cannotRead: filter.trim() ? undefined : (computers.get(group.id)?.cannot_read ?? undefined),
      }))
      .filter((group) => group.programs.length > 0),
  };
}

/** A program made of several, each by the last part of its key, with how it last ended. */
export function partsWords(program: Program, reading: ProgramsReading): string {
  return program.parts
    .map((part) => {
      const line = `${part.key.slice(part.key.indexOf(":") + 1)}: ${part.result}`;
      const elsewhere =
        part.computer === program.computer
          ? null
          : reading.computers.find((computer) => computer.id === part.computer)?.name;
      return elsewhere ? `${line} (${elsewhere})` : line;
    })
    .join("\n");
}
