import { automationRuleTitle } from "@shared/automationWords";
import { type DeviceView, deviceLabel, isPhone } from "@shared/devices";
import type { ForkFeature } from "@shared/forkTable";
import type { ProgramsView } from "@shared/programs";
import type { RunbookView } from "@shared/runbooks";
import { SETTINGS_SECTION_NAMES, type SettingsShow } from "@shared/showActions";
import type { KnowledgeService } from "../knowledge/knowledgeService";
import type { InboxRow } from "../storage/inboxStore";
import type { TaskService } from "../tasks/taskService";
import type { RepoRegistry } from "../workspace/repoRegistry";
import { excerptOf } from "./answerDelivery";
import type { Scheduler } from "./scheduler";

/** What a Settings item is, and what it is called. */
export type OpenSettingsItem = { what: string; title: string };

/** Looks an item up by the names show-settings takes; undefined for one this home does not hold. */
export type OpenSettingsLookup = (open: SettingsShow) => OpenSettingsItem | undefined;

/** One message's open Settings place, with its opening words where several messages share an input. */
export type SettingsInFront = { open: SettingsShow; words?: string };

/**
 * The titles of what Settings can have open, read on the first mate's own
 * computer: the window sends an id alone, so no title or content it holds is
 * taken on its word. A section with no entry here, Secrets and Integrations
 * among them, is named by its page alone whatever the message carries.
 */
export function openSettingsLookup(from: {
  knowledge: Pick<KnowledgeService, "directions" | "window">;
  scheduler: Pick<Scheduler, "saved">;
  tasks: Pick<TaskService, "projects">;
  repos: Pick<RepoRegistry, "get">;
  devices: () => readonly DeviceView[];
  programs: () => ProgramsView;
  /**
   * The features Settings lists, passed in because they come from FORK.md
   * through a bundler-only import that the journeys importing this file cannot load.
   */
  forkFeatures: () => readonly ForkFeature[];
  runbooks: () => readonly RunbookView[];
}): OpenSettingsLookup {
  const titled = (what: string, title: string | undefined) => (title ? { what, title } : undefined);
  const lookups: Record<string, (item: string) => OpenSettingsItem | undefined> = {
    knowledge: (item) => {
      const [, kind, id = "", revision] =
        /^(d|tab|entry):([a-z0-9-]+)(?:@(\d+))?$/.exec(item) ?? [];
      if (kind === "d") {
        const read = from.knowledge.directions.read({ id });
        if (read.state !== "ready") return undefined;
        return titled("direction", read.direction.title ?? read.direction.text);
      }
      if (kind === "entry") {
        const read = from.knowledge.window.entry({
          id,
          ...(revision ? { revision: Number(revision) } : {}),
        });
        return read.state === "ready" ? titled(read.entry.kind, read.entry.title) : undefined;
      }
      const tab = KNOWLEDGE_TABS[id];
      return kind === "tab" ? titled("tab", tab) : undefined;
    },
    automation: (item) => {
      const rule = from.scheduler.saved(item);
      return rule && titled("automation", automationRuleTitle(rule));
    },
    projects: (item) =>
      titled("project", from.tasks.projects.get(item)?.name ?? from.repos.get(item)?.name),
    devices: (item) => {
      const device = from.devices().find((one) => one.id === item);
      return device && titled(isPhone(device) ? "phone" : "computer", deviceLabel(device));
    },
    "jobs-and-programs": (item) =>
      titled(
        "program",
        from.programs().reading?.programs.find((program) => program.id === item)?.name,
      ),
    fork: (item) =>
      titled("feature", from.forkFeatures().find((feature) => feature.id === item)?.name),
    runbooks: (item) =>
      titled("runbook", from.runbooks().find((book) => book.id === item && !book.error)?.name),
  };
  return ({ section, item }) => (item === undefined ? undefined : lookups[section]?.(item));
}

// i18n-exempt: the tabs as the first mate's model reads them, never shown to a person
const KNOWLEDGE_TABS: Record<string, string> = {
  directions: "Directions",
  graph: "Graph",
  concepts: "Concepts",
  findings: "Findings",
};

/** What the captain calls these where Settings shows them, when it is not the app's own name. */
const CALLED: Record<string, string> = { direction: "rule", automation: "rule" };

/**
 * The Settings page the captain had in front, and what was open on it. The
 * line carries its own caveat, as the card on screen's does: "this rule" is
 * what the captain asked it to settle, and nothing else is.
 */
export function settingsHintLine(
  { open, words }: SettingsInFront,
  lookup: OpenSettingsLookup | undefined,
): string {
  const names: Record<string, string> = SETTINGS_SECTION_NAMES;
  const item = lookup?.(open);
  // i18n-exempt: served only to the first mate's model
  const page = `Settings → ${names[open.section] ?? open.section}`;
  // i18n-exempt: served only to the first mate's model
  const shown = item
    ? `${page} with ${item.what} "${excerptOf(item.title)}" (${open.item}) open`
    : page;
  const sent = words === undefined ? "this" : `"${excerptOf(words)}"`;
  const called = !item || item.what === "tab" ? "page" : (CALLED[item.what] ?? item.what);
  // i18n-exempt: served only to the first mate's model
  return `${shown} was in front as the captain sent ${sent}, and a label beside their message named it. "This ${called}" and words like it mean it; otherwise it is not necessarily the topic. It grants nothing`;
}

/**
 * The Settings places one input's messages kept, oldest first: the captain's
 * messages that waited on the lane, then the one they are sending now. Where
 * several messages share the input each line names its own, since "this rule"
 * in one is not the rule open at the next.
 */
export function settingsInFront(
  rows: readonly InboxRow[],
  live?: { words: string; settings?: SettingsShow },
): SettingsInFront[] {
  const messages = [
    ...rows.flatMap((row) => (row.facts?.kind === "captain-turn" ? [row.facts] : [])),
    ...(live ? [live] : []),
  ];
  return messages.flatMap(({ settings, words }) =>
    settings ? [{ open: settings, ...(messages.length > 1 ? { words } : {}) }] : [],
  );
}
