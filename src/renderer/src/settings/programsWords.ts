import { formatDateTime } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import type { Program, ProgramsReading } from "@shared/programs";

const WHEN: Intl.DateTimeFormatOptions = {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
};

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

export type ProgramGroup = { id: string; name: string; programs: Program[]; cannotRead?: string };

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
  const words = filter.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const holds = (...texts: (string | null | undefined)[]) => {
    const text = texts.join("\n").toLocaleLowerCase();
    return words.every((word) => text.includes(word));
  };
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
        cannotRead: words.length ? undefined : (computers.get(group.id)?.cannot_read ?? undefined),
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
