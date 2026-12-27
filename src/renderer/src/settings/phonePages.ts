import type { AccountView } from "@shared/accounts";
import type { AddedItem } from "@shared/addedItems";
import { addedStateLine } from "@shared/addedItemWords";
import type {
  AutomationList,
  AutomationRule,
  AutomationRun,
  AutomationSave,
} from "@shared/automation";
import {
  automationDateWords,
  automationEventWords,
  automationLooksFailingWords,
  automationNextWords,
  automationRuleTitle,
  automationStateTone,
  automationStateWords,
  automationSummary,
  automationWhenWords,
  automationZoneOf,
  automationZoneWords,
} from "@shared/automationWords";
import { COST_LIMIT_DEFAULT_USD, type CostLimit } from "@shared/costLimit";
import { isCustomApiProvider } from "@shared/customApi";
import { DECISION_CARDS, DECISION_CARDS_WORDS, decisionCardsOf } from "@shared/decisionCards";
import { hereAs } from "@shared/deviceNames";
import type { ForkFeatureArea } from "@shared/forkFeatures";
import { joinedRow } from "@shared/i18n/direction";
import { formatList, formatNumber } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import type { IntegrationsView } from "@shared/integrations";
import type { Program, ProgramsReading, ProgramsView } from "@shared/programs";
import { catalogEntry, isOneActiveProvider, type ProviderView } from "@shared/providers";
import type { AccountSpend, QuotaSnapshotView } from "@shared/quota";
import { hostTakesBatches, projectDeliveryChoices, type RepoView } from "@shared/repos";
import type { ProjectRunbookView, RunbookView } from "@shared/runbooks";
import { runbookName, runbooksSummary } from "@shared/runbookWords";
import { type DeviceSignIns, signInPlace, wordedPlace } from "@shared/signIns";
import type { ProjectView } from "@shared/tasks";
import {
  DEFAULT_USAGE_QUERY,
  type UsagePeriod,
  type UsageSummary,
  type UsageUnit,
  usageValue,
} from "@shared/usage";
import {
  AUTONOMY_SWITCH_NAME,
  AUTONOMY_WORDS,
  PROJECT_DELIVERY_WORDS,
  RIGOR_LABELS,
  RIGOR_WORDS,
} from "@shared/vocabulary";
import { rowSaysMonth, spendParts } from "../accounts/accountSpendWords";
import { orderedAccounts } from "../accounts/signInFlow";
import { quotaMicroMeterLook } from "../design/quota/quotaMeterLook";
import {
  accountsSummary,
  awayNote,
  clockOf,
  computerTabWhy,
  DEVICE_SIGN_INS_WORDS,
  groupRowView,
  rowView,
} from "./accountRows";
import {
  AUTOMATION_SHEET_WORDS,
  automationRuleLine,
  automationRunbookNote,
  automationStoppedWhen,
  DELIVERY_TONES,
  deliveryNote,
  heldOpenNote,
  type ListenedEvent,
  localClockWords,
  previewPrompt,
  reviewCanTurnOn,
  reviewFacts,
  ruleProjectWords,
  runPromptTitle,
  runStateWords,
  runWords,
  startTaskFacts,
} from "./automationWords";
import {
  type OneActiveSeat,
  oneActiveCaption,
  oneActiveSeats,
  saysNotActive,
} from "./oneActiveGroup";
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
import { projectAccountNames } from "./projectAccountsWords";
import { PROJECT_COST_WORDS } from "./projectCostWords";
import { projectEntries } from "./projectGroups";
import {
  batchNoHostWords,
  fileSettingWords,
  PROJECT_POLICY_WORDS,
  PROJECT_ROW_WORDS,
  projectRowWords,
  projectsSummary,
  runsOnWhere,
} from "./projectsWords";
import { CREW_PREFERRED_MARK, SUBSCRIPTIONS_WORDS } from "./subscriptionsWords";
import {
  formatAmount,
  formatRecorded,
  milestoneWords,
  modelLine,
  modelName,
  PERIOD_WORDS,
  periodLabel,
  readouts,
  SCOPE_WORDS,
  shortDate,
  sortedModels,
  UNIT_WORDS,
  usageSummaryLine,
  whereRows,
} from "./usageWords";

/**
 * The phone's Settings pages, built on the computer's own row rules and
 * words (docs/ios.md, "Settings pages in the computer's words"). The phone
 * reads what the computer's Settings reads, runs these functions on it and
 * draws what they answer, so an account's verdict, a rule's next run or a
 * project's rigor reads on the phone exactly as it does on the computer,
 * with no second copy of a rule or a sentence in Swift.
 *
 * Each function is pure: the raw answers in, one page of display rows out.
 * `home` is the name of the computer the first mate lives on, which every
 * sentence that says "this computer" names instead, as a computer that
 * controls it does (docs/view.md, "Settings on a view"). What a page
 * changes goes through the computer's existing actions; signing in, and
 * making, editing or deleting, stay on the computer, and each page says so.
 */

/** Sentences only the phone says: where the things it leaves to the computer are done. */
export const PHONE_SETTINGS_WORDS = {
  /** Where a waiting account signs in: "Sign in on Mac mini.", with the row's own action where it has one. */
  signIn: (where: string, action = m.settingsPhoneSignInAction()) =>
    m.settingsPhoneSignIn({ action, where }),
  accountsThere: (home: string) => m.settingsPhoneAccountsThere({ home }),
  get noAccounts() {
    return m.settingsPhoneNoAccounts();
  },
  /** When the allowance was last read, opposite the accounts' count. */
  asOf: (time: string) => m.settingsSubscriptionsAsOfTime({ time }),
  noAutomations: (home: string) => m.settingsPhoneNoAutomations({ home }),
  automationsThere: (home: string) => m.settingsPhoneAutomationsThere({ home }),
  pauseAllAsk: (count: number) => m.settingsPhonePauseAllAsk({ count }),
  /** Why a rule stopped, then where its integration is picked again. */
  stoppedThere: (reason: string, home: string) => m.settingsPhoneStoppedThere({ reason, home }),
  /** Why a rule its connection's Use on keeps out reads nothing, then where Use on changes. */
  limitedThere: (home: string) => m.settingsPhoneUseOnThere({ home }),
  get byFirstMate() {
    return m.settingsPhoneByFirstMate();
  },
  get nextRun() {
    return m.settingsPhoneNextRun();
  },
  get lastRan() {
    return m.settingsPhoneLastRan();
  },
  usageThere: (home: string) => m.settingsPhoneUsageThere({ home }),
  projectsThere: (home: string) => m.settingsPhoneProjectsThere({ home }),
  noProjects: (home: string) => m.settingsPhoneNoProjects({ home }),
  get save() {
    return m.settingsPhoneSave();
  },
  get runbooksLead() {
    return m.settingsPhoneRunbooksLead();
  },
};

type DotTone = "ok" | "ring" | "warn" | "danger" | "idle" | "busy" | "captain";

export type PhoneMeter = {
  id: string;
  label: string;
  /** "74%", or "–" for a window that was not read. */
  text: string;
  fill: number;
  bar: string;
  figure: string;
  clock?: number;
  stale: boolean;
  reset?: string;
};

export type PhoneAccountRow = {
  id: string;
  provider: string;
  name: string;
  sub: string;
  dot: DotTone;
  dotLabel: string;
  /** The marks beside its name, in the computer's order: crew work prefers it, the first mate runs on it, its Use on. */
  marks: string[];
  meters: PhoneMeter[];
  verdict?: { text: string; tone: "ok" | "danger" | "warn" | "neutral" };
  state?: { text: string; danger: boolean };
  /** Where to sign in, on a row that waits for one: the phone starts no sign-in. */
  signIn?: string;
  /**
   * Its place in its provider's one-at-a-time group, as the computer draws
   * it (`oneActiveSeats`): the rail's stop, lit for the account in use and
   * named in `stop`, and the group's caption on its first row; `dimmed`
   * where it says "not active" in its verdict's place. Read only.
   */
  group?: {
    place: OneActiveSeat["place"];
    inUse: boolean;
    stop: string;
    caption?: string;
    dimmed: boolean;
  };
};

export type PhoneAccountGroup = {
  id: string;
  label?: string;
  line?: string;
  note?: string;
  empty?: string;
  /**
   * While its computer's pick carries the `--warn` mark, as the desktop's
   * computer tab does: the pick's spoken name, its label and why.
   */
  marked?: string;
  rows: PhoneAccountRow[];
};

export type PhoneIntelligence = {
  summary: string;
  asOf?: string;
  /**
   * With more than one computer, the name of the pick between them; the page
   * shows one computer's group at a time, as the desktop's computer tabs do.
   */
  computers?: string;
  groups: PhoneAccountGroup[];
  /** What a mark beside an account's name means, for each mark some row shows. */
  marks: { mark: string; words: string }[];
  foot: string;
};

export type IntelligenceInput = {
  accounts: AccountView[];
  snapshot: QuotaSnapshotView | null;
  providers: ProviderView[];
  /** The computers that run work, or none where the first mate offers no Devices. */
  devices: DeviceSignIns[];
  firstmateAccount: string | null;
  home: string;
  now: number;
};

function accountRow(
  account: AccountView,
  quota: QuotaSnapshotView | null | undefined,
  providerName: (id: string) => string,
  place: { who: string; where: string },
  firstmate: boolean,
  now: number,
  /** The home's month for every account (`QuotaSnapshotView.spend`): it books a computer's turns too. */
  spend: readonly AccountSpend[] | undefined,
  seat?: OneActiveSeat,
): PhoneAccountRow {
  const view = rowView(account, quotaRowOf(quota, account.id), now);
  const dimmed = saysNotActive(seat, view);
  if (dimmed) view.verdict = { text: m.settingsSubscriptionsNotActive(), tone: "neutral" };
  const provider = providerName(account.providerId);
  const month =
    spend && rowSaysMonth(account)
      ? spendParts(spend.find((entry) => entry.accountId === account.id)).join(" · ")
      : undefined;
  const stateText = [view.stateText, month].filter(Boolean).join(" ");
  const stale = view.kind === "stale";
  // The first-run sentence already says where to sign in; every other waiting row gets the line.
  const saysWhere = view.stateText === SUBSCRIPTIONS_WORDS.claudeFirstRun;
  return {
    id: account.id,
    provider,
    name: account.label,
    // The plan or email that opens it is Latin where the words after it are the phone's language.
    sub: joinedRow(view.sub.split(" · ")),
    dot: view.dot,
    dotLabel: view.dotLabel,
    marks: [
      // A one-at-a-time provider's account in use shows by its lit stop, in a group.
      ...(account.pinned && !isOneActiveProvider(account.providerId) ? [CREW_PREFERRED_MARK] : []),
      ...(firstmate ? [SUBSCRIPTIONS_WORDS.firstmateAccountTag] : []),
      // Use on's quiet tag, as the computer's row shows it: absent on All projects.
      ...(account.useOn
        ? [m.settingsSubscriptionsUseOnCount({ count: account.useOn.length })]
        : []),
    ],
    meters: view.meters.map((meter) => {
      const look = quotaMicroMeterLook({
        percentRemaining: meter.percent,
        pace: meter.pace,
        clockPercent: meter.clock,
        stale,
      });
      return {
        id: meter.id,
        label: meter.label,
        text: look.text,
        fill: look.fill,
        bar: look.bar,
        figure: look.figure,
        ...(look.clock !== undefined ? { clock: look.clock } : {}),
        stale,
        ...(meter.resetText ? { reset: meter.resetText } : {}),
      };
    }),
    ...(view.verdict ? { verdict: view.verdict } : {}),
    ...(stateText
      ? {
          state: {
            text: hereAs(stateText, place.who),
            danger: view.stateTone === "danger",
          },
        }
      : {}),
    ...(view.signIn && !saysWhere
      ? { signIn: PHONE_SETTINGS_WORDS.signIn(place.where, view.signInLabel) }
      : {}),
    ...(seat
      ? {
          group: {
            place: seat.place,
            inUse: seat.inUse,
            stop: seat.inUse
              ? m.settingsSubscriptionsStopActive({ account: account.label, provider })
              : m.settingsSubscriptionsStopNotActive({ account: account.label }),
            ...(seat.place === "first" ? { caption: oneActiveCaption(seat) } : {}),
            dimmed,
          },
        }
      : {}),
  };
}

/** One account's allowance in a reading, as its row reads it. */
function quotaRowOf(quota: QuotaSnapshotView | null | undefined, accountId: string) {
  return quota?.providers.find((entry) => entry.accountId === accountId);
}

/**
 * Settings → Intelligence on the phone: every account, grouped by the
 * computer it is on, one computer at a time once there are two. Read only.
 */
export function intelligencePage(input: IntelligenceInput): PhoneIntelligence {
  const { accounts, snapshot, providers, devices, home, now } = input;
  const nameIn = (list: readonly ProviderView[]) => (id: string) =>
    list.find((provider) => provider.id === id)?.name ??
    providers.find((provider) => provider.id === id)?.name ??
    catalogEntry(id)?.name ??
    (isCustomApiProvider(id) ? m.settingsGeneralCustomApi() : id);
  const homeListed = orderedAccounts(accounts, providers);
  const homeSeats = oneActiveSeats(homeListed);
  const homeRows = homeListed.map((account) =>
    accountRow(
      account,
      snapshot,
      nameIn(providers),
      { who: home, where: m.placeOn({ computer: home }) },
      input.firstmateAccount === account.id,
      now,
      snapshot?.spend,
      homeSeats.get(account.id),
    ),
  );
  // The desktop's tab marks (`ComputerAccountGroups`), from the same rules and words.
  const marked = (label: string, why: string | null) =>
    why === null ? {} : { marked: m.settingsSubscriptionsComputerMarked({ computer: label, why }) };
  const groups: PhoneAccountGroup[] = [
    {
      id: "home",
      ...(devices.length > 0
        ? {
            label: home,
            ...marked(
              home,
              computerTabWhy(
                homeListed.map((account) =>
                  groupRowView(account, quotaRowOf(snapshot, account.id), now, false),
                ),
                null,
              ),
            ),
          }
        : {}),
      ...(homeRows.length === 0 ? { empty: PHONE_SETTINGS_WORDS.noAccounts } : {}),
      rows: homeRows,
    },
    ...devices.map((device): PhoneAccountGroup => {
      const place = wordedPlace(signInPlace(device));
      const note = awayNote(device);
      const listed = orderedAccounts(
        device.signIns?.accounts ?? [],
        device.signIns?.providers ?? [],
      );
      const seats = oneActiveSeats(listed);
      const rows = listed.map((account) =>
        accountRow(
          account,
          device.signIns?.quota,
          nameIn(device.signIns?.providers ?? []),
          place,
          false,
          now,
          snapshot?.spend,
          seats.get(account.id),
        ),
      );
      const why = computerTabWhy(
        listed.map((account) =>
          groupRowView(account, quotaRowOf(device.signIns?.quota, account.id), now, true),
        ),
        note,
      );
      return {
        id: device.deviceId,
        label: place.label,
        line: DEVICE_SIGN_INS_WORDS.own(place.where),
        ...(note ? { note } : {}),
        ...marked(place.label, why),
        ...(rows.length === 0
          ? {
              empty: device.unanswered
                ? DEVICE_SIGN_INS_WORDS.unanswered(place.who, home)
                : DEVICE_SIGN_INS_WORDS.none,
            }
          : {}),
        rows,
      };
    }),
  ];
  const every = groups.flatMap((group) => group.rows);
  return {
    summary: accountsSummary(every.map((row) => ({ signIn: row.signIn !== undefined }))),
    ...(snapshot && snapshot.providers.length > 0
      ? { asOf: PHONE_SETTINGS_WORDS.asOf(clockOf(snapshot.fetchedAt)) }
      : {}),
    ...(groups.length > 1 ? { computers: m.settingsSubscriptionsComputers() } : {}),
    groups,
    marks: [
      ...(every.some((row) => row.marks.includes(CREW_PREFERRED_MARK))
        ? [{ mark: CREW_PREFERRED_MARK, words: SUBSCRIPTIONS_WORDS.crewPreferredMarkTitle }]
        : []),
      ...(every.some((row) => row.marks.includes(SUBSCRIPTIONS_WORDS.firstmateAccountTag))
        ? [
            {
              mark: SUBSCRIPTIONS_WORDS.firstmateAccountTag,
              words: SUBSCRIPTIONS_WORDS.firstmateAccountTagTitle,
            },
          ]
        : []),
    ],
    foot: PHONE_SETTINGS_WORDS.accountsThere(home),
  };
}

/** What a rule's one button does: pause or resume it, or open a draft's review. */
/** A rule's one action; Apply carries the commit of the change its page showed. */
export type PhoneRuleAction =
  | { id: "pause" | "resume" | "review"; label: string }
  | { id: "apply"; label: string; commit: string };

export type PhoneRuleRow = {
  id: string;
  title: string;
  tone: DotTone;
  /** The schedule in a few words. */
  when: string;
  /** Its next run under its term, in the rule's own time zone; its state alone when it has none. */
  next: { term?: string; value: string };
  action?: PhoneRuleAction;
};

/** A row of a phone list page (Programs' shape): its mark, its name, and its second line longest wording first. */
export type PhoneListRow = { id: string; name: string; mark: DotTone; lines: string[] };

/** A group of a phone list page, with how many it holds as the page's numbers are written. */
export type PhoneListGroup<Row> = { id: string; label: string; count: string; rows: Row[] };

export type PhoneAutomation = {
  summary: string;
  lead: string;
  unreadable?: string;
  /** Every rule in the computer's order, each with its one action, as Android's page draws them. */
  rules: PhoneRuleRow[];
  empty?: string;
  /** The Find field's words, with how many rules it looks through. */
  find: string;
  /** The rules Find holds: those to look at first, then the rest; a group with none is left out. */
  listed: PhoneListGroup<PhoneListRow>[];
  /** What stands in the list's place when Find holds none. */
  noMatch?: string;
  pauseAll: { label: string; ask: string; enabled: boolean };
  foot: string;
};

function ruleWhen(rule: AutomationRule): string {
  return rule.stopped ? automationStoppedWhen(rule) : automationWhenWords(rule.spec, rule.when);
}

function runsNext(rule: AutomationRule): boolean {
  return rule.state === "enabled" && rule.nextFire !== null;
}

function ruleAction(rule: AutomationRule): PhoneRuleAction | undefined {
  // A change to a project file waits for the captain before anything else (docs/project-files.md).
  if (rule.pending)
    return { id: "apply", label: m.projectFilesApply(), commit: rule.pending.commit };
  if (rule.state === "enabled") return { id: "pause", label: m.settingsAutomationPause() };
  if (rule.state === "paused") return { id: "resume", label: m.settingsAutomationResume() };
  // A stopped event rule waits for its integration, which is picked on the computer.
  if (rule.state === "draft" && !rule.stopped)
    return { id: "review", label: m.settingsAutomationEnable() };
  return undefined;
}

/** Settings → Automation on the phone: every rule with its state, schedule and next run. */
export function automationPage(input: {
  list: AutomationList;
  home: string;
  find?: string;
}): PhoneAutomation {
  const { list, home, find = "" } = input;
  const unreadable = list.state === "unavailable";
  const running = list.rules.filter((rule) => rule.state === "enabled").length;
  const found = list.rules.filter((rule) =>
    holdsEveryWord(find, rule.name, rule.prompt, automationWhenWords(rule.spec, rule.when)),
  );
  const row = (rule: AutomationRule): PhoneListRow => ({
    id: rule.id,
    name: automationRuleTitle(rule),
    mark: rule.failing ? "warn" : automationStateTone(rule),
    lines: automationRuleLine(rule).wordings,
  });
  // The desktop's groups (AutomationTab.tsx): the failing rules to look at, then the rest.
  const listed = [
    {
      id: "to-look-at",
      label: m.settingsProgramsToLookAt(),
      rows: found.filter((rule) => rule.failing).map(row),
    },
    {
      id: "rules",
      label: m.settingsAutomationRules(),
      rows: found.filter((rule) => !rule.failing).map(row),
    },
  ].filter((group) => group.rows.length > 0);
  return {
    summary: automationSummary(list.rules, unreadable),
    lead: m.settingsPhoneAutomationLead(),
    ...(unreadable ? { unreadable: m.settingsAutomationUnreadable() } : {}),
    find: m.settingsAutomationFind({ count: list.rules.length }),
    listed: listed.map((group) => ({ ...group, count: formatNumber(group.rows.length) })),
    ...(list.rules.length > 0 && found.length === 0
      ? { noMatch: m.settingsAutomationNoMatch() }
      : {}),
    rules: list.rules.map((rule) => {
      const action = ruleAction(rule);
      return {
        id: rule.id,
        title: automationRuleTitle(rule),
        tone: automationStateTone(rule),
        when: ruleWhen(rule),
        next: {
          ...(runsNext(rule) ? { term: PHONE_SETTINGS_WORDS.nextRun } : {}),
          value: automationNextWords(rule),
        },
        ...(action ? { action } : {}),
      };
    }),
    ...(list.rules.length === 0 && !unreadable
      ? { empty: PHONE_SETTINGS_WORDS.noAutomations(home) }
      : {}),
    pauseAll: {
      label: m.settingsAutomationPauseAll(),
      ask: PHONE_SETTINGS_WORDS.pauseAllAsk(running),
      enabled: running > 0,
    },
    foot: PHONE_SETTINGS_WORDS.automationsThere(home),
  };
}

/** One fact of a page: its term over its value, or over `lines` when the value is a list read one a line. */
export type PhoneFact = {
  term: string;
  value: string;
  lines?: string[];
  prompt?: true;
  /** Words of a computer's, such as a command or a path. */
  mono?: true;
};

export type PhoneRun = {
  id: number;
  tone: DotTone;
  state: string;
  line: string;
  note?: string;
  led: string[];
  /** What the kept prompt is called: the prompt as sent, or the events a look skipped. */
  promptTitle: string;
  prompt: string;
};

export type PhoneRule = {
  id: string;
  title: string;
  tone: DotTone;
  state: string;
  notes: string[];
  facts: PhoneFact[];
  action?: PhoneRuleAction;
  /** A draft's review: what turning it on means, and the save that turns it on. */
  review?: {
    title: string;
    facts: PhoneFact[];
    turnOn: string;
    back: string;
    canTurnOn: boolean;
    save: AutomationSave;
  };
  history: {
    title: string;
    empty: string;
    ledTo: string;
    /** Whether the runs have been read: until then the page says nothing about them. */
    read: boolean;
    runs: PhoneRun[];
  };
  foot: string;
};

export type RuleInput = {
  rule: AutomationRule;
  /** The rule's next dates as the computer plans them (`inf:automation:preview`), or null while they are unread. */
  dates: number[] | null;
  /** Its runs, newest first, or null while they are unread. */
  runs: AutomationRun[] | null;
  /** The projects a rule can be about, as the computer's Automation lists them (`inf:projects:list`). */
  projects: Pick<ProjectView, "id" | "name" | "archived">[];
  integrations: IntegrationsView | null;
  home: string;
  now: number;
};

function listenedOf(
  rule: AutomationRule,
  view: IntegrationsView | null,
): ListenedEvent | undefined {
  const spec = rule.spec;
  if (spec.kind !== "event") return undefined;
  const integration = view?.integrations.find((one) => one.id === spec.integration);
  const event = integration?.events?.find((one) => one.name === spec.event);
  if (!integration || !event) return undefined;
  return {
    when: rule.when ?? automationEventWords(event.label, integration.name),
    every: event.every,
    ...(event.filters ? { filters: event.filters } : {}),
  };
}

/** Where a rule from a repository's files comes from, and a change that waits for Apply. */
function fileNotes(rule: AutomationRule): string[] {
  const { source, pending } = rule;
  if (!source) return [];
  const commit = (sha: string) => sha.slice(0, 7);
  return [
    m.projectFilesSource({
      file: `${source.repository}/${source.md}`,
      commit: commit(source.commit),
    }),
    m.projectFilesSetup({ json: source.json, md: source.md }),
    ...(pending
      ? [
          "removed" in pending
            ? m.projectFilesPendingRemoved({ commit: commit(pending.commit) })
            : m.projectFilesPending({ commit: commit(pending.commit) }),
        ]
      : []),
  ];
}

/** What Apply would make the rule: its new name and times, then its new prompt. */
function pendingFacts(rule: AutomationRule): PhoneFact[] {
  const pending = rule.pending;
  if (!pending || "removed" in pending) return [];
  return [
    {
      term: m.projectFilesAfter(),
      value: joinedRow([
        pending.name || automationRuleTitle(pending),
        automationWhenWords(pending.spec),
      ]),
    },
    { term: m.settingsAutomationPrompt(), value: pending.prompt, prompt: true as const },
  ];
}

/** The filters an event rule is held to, by the field's own words; a field left empty says nothing. */
function filterFacts(
  rule: AutomationRule,
  listened: ReturnType<typeof listenedOf>,
): { term: string; value: string }[] {
  const filter = rule.spec.kind === "event" ? (rule.spec.filter ?? {}) : {};
  return (listened?.filters ?? []).flatMap((field) => {
    const value = filter[field.name];
    return value ? [{ term: field.label, value }] : [];
  });
}

/** One rule's page: what it is, the prompt as the first mate gets it, its one action and its runs. */
export function automationRulePage(input: RuleInput): PhoneRule {
  const { rule, home, now } = input;
  const dates = input.dates ?? [];
  const projects = input.projects.filter((one) => !one.archived);
  const zone = automationZoneOf(rule.spec);
  const calendar = rule.spec.kind === "daily" || rule.spec.kind === "weekly";
  // A rule that runs once names that one time, whether it is still to come or has passed.
  const prompt = previewPrompt(
    rule.spec,
    rule.prompt,
    rule.spec.kind === "once" ? [rule.spec.at] : dates,
    now,
    rule.startTask !== undefined,
  );
  const action = ruleAction(rule);
  const listened = listenedOf(rule, input.integrations);
  return {
    id: rule.id,
    title: automationRuleTitle(rule),
    tone: automationStateTone(rule),
    state: automationStateWords(rule),
    notes: [
      ...(rule.failing ? automationLooksFailingWords(rule.failing) : []),
      ...(rule.stopped
        ? [
            rule.stoppedBy === "use-on"
              ? PHONE_SETTINGS_WORDS.limitedThere(home)
              : PHONE_SETTINGS_WORDS.stoppedThere(rule.stopped, home),
          ]
        : []),
      ...(rule.state === "draft" && !rule.stopped ? [AUTOMATION_SHEET_WORDS.draftNote] : []),
      ...(rule.runbook ? [automationRunbookNote(rule.runbook)] : []),
      // A rule from a repository's files names its file below instead.
      ...(rule.captainRequested || rule.source ? [] : [PHONE_SETTINGS_WORDS.byFirstMate]),
      ...fileNotes(rule),
    ],
    facts: [
      { term: m.settingsAutomationWhen(), value: ruleWhen(rule) },
      ...(calendar
        ? [
            {
              term: m.settingsAutomationTimeZone(),
              value: zone ? automationZoneWords(zone) : localClockWords(home),
            },
          ]
        : []),
      // What an event rule waits for, which a skipped look's note in the runs below refers to.
      ...(rule.spec.kind === "event" && rule.spec.waitsFor
        ? [{ term: m.automationWaitsFor(), value: rule.spec.waitsFor }]
        : []),
      // Only the fields it is held to: an event's others are its own to word.
      ...filterFacts(rule, listened),
      { term: m.settingsAutomationProject(), value: ruleProjectWords(rule.projectId, projects) },
      ...startTaskFacts(rule.startTask),
      // The state above already says why a rule has no next run.
      ...(runsNext(rule)
        ? [{ term: PHONE_SETTINGS_WORDS.nextRun, value: automationNextWords(rule) }]
        : []),
      ...(rule.lastFired !== null
        ? [{ term: PHONE_SETTINGS_WORDS.lastRan, value: automationDateWords(rule.lastFired) }]
        : []),
      // The prompt names its scheduled time from the next dates, so it waits for them.
      ...(input.dates === null
        ? []
        : [
            {
              term: rule.startTask ? m.automationTaskGets() : m.settingsAutomationFirstMateGets(),
              value: prompt,
              prompt: true as const,
            },
          ]),
      ...pendingFacts(rule),
    ],
    ...(action ? { action } : {}),
    ...(action?.id === "review"
      ? {
          review: {
            title: m.settingsAutomationTurnOnQuestion(),
            facts: reviewFacts(
              {
                spec: rule.spec,
                dates,
                prompt,
                projectId: rule.projectId,
                listened,
                startTask: rule.startTask,
              },
              projects,
              home,
            ),
            turnOn: m.settingsAutomationTurnOn(),
            back: m.settingsAutomationBack(),
            canTurnOn: reviewCanTurnOn(rule.spec, dates),
            save: {
              id: rule.id,
              name: rule.name ?? "",
              spec: rule.spec,
              prompt: rule.prompt,
              ...(rule.projectId ? { projectId: rule.projectId } : {}),
              enable: true,
            },
          },
        }
      : {}),
    history: {
      title: m.settingsAutomationHistory(),
      empty: m.settingsAutomationNothingRun(),
      ledTo: m.settingsAutomationLedTo(),
      read: input.runs !== null,
      runs: (input.runs ?? []).map((run) => {
        const note = heldOpenNote(run) ?? deliveryNote(run);
        return {
          id: run.id,
          tone: DELIVERY_TONES[run.delivery],
          state: runStateWords(run),
          line: `${runWords(run)} · ${m.settingsAutomationVersion({ version: String(run.revision) })}${
            rule.source && run.sourceCommit
              ? ` · ${m.projectFilesSource({ file: rule.source.md, commit: run.sourceCommit.slice(0, 7) })}`
              : ""
          }`,
          ...(note ? { note } : {}),
          led: [
            ...run.tasks.map((task) => `${task.key} ${task.title}`),
            ...run.cards.map((card) =>
              card.open
                ? m.settingsAutomationCard({ title: card.title })
                : m.settingsAutomationPastCard({ title: card.title }),
            ),
          ],
          promptTitle: runPromptTitle(run),
          prompt: run.prompt,
        };
      }),
    },
    foot: PHONE_SETTINGS_WORDS.automationsThere(home),
  };
}

export type PhoneUsage = {
  summary: string;
  periods: { value: UsagePeriod; label: string }[];
  units: { value: UsageUnit; label: string }[];
  period: UsagePeriod;
  unit: UsageUnit;
  label: string;
  /** Nothing recorded in the period: the title and its line, in place of every figure. */
  empty?: { title: string; line: string };
  readouts: { label: string; value: string; note: string }[];
  daily: {
    title: string;
    note: string;
    first: string;
    last: string;
    peak: string;
    /** Each day's share of the largest day, 0-1, oldest first, today last. */
    bars: { date: string; share: number; value: string }[];
  };
  models: { title: string; rows: { id: string; name: string; line: string; value: string }[] };
  where: {
    title: string;
    legend: string;
    rows: { id: string; name: string; value: string; depth: 0 | 1 }[];
  };
  milestone: { title: string; note: string };
  foot: string;
};

/** Settings → Usage on the phone: the period's readouts, days, models and where it went. Read only. */
export function usagePage(input: {
  summary: UsageSummary;
  unit: UsageUnit;
  home: string;
}): PhoneUsage {
  const { summary, unit, home } = input;
  const values = summary.days.map((day) => usageValue(day.amount, unit) ?? 0);
  const max = Math.max(0, ...values);
  const where = whereRows(
    summary.where,
    unit,
    summary.query.scope === "all" || summary.query.scope === "firstmate",
  );
  const first = summary.days[0]?.date;
  const last = summary.days.at(-1)?.date;
  return {
    summary: usageSummaryLine(summary),
    periods: (Object.keys(PERIOD_WORDS) as UsagePeriod[]).map((value) => ({
      value,
      label: PERIOD_WORDS[value],
    })),
    units: (Object.keys(UNIT_WORDS) as UsageUnit[]).map((value) => ({
      value,
      label: UNIT_WORDS[value],
    })),
    period: summary.query.period,
    unit,
    label: periodLabel(summary),
    ...(summary.total.records === 0
      ? {
          empty: { title: m.settingsUsageEmptyTitle(), line: m.settingsUsageEmptyLead() },
        }
      : {}),
    readouts: readouts(summary, unit),
    daily: {
      title: m.settingsUsageDailyHeading(),
      note: m.settingsPhoneTodayPartial(),
      first: first ? shortDate(first) : "",
      last: last ? shortDate(last) : "",
      peak: formatAmount(
        summary.days.reduce(
          (best, day) =>
            (usageValue(day.amount, unit) ?? 0) > (usageValue(best, unit) ?? 0) ? day.amount : best,
          summary.days[0]?.amount ?? summary.total,
        ),
        unit,
      ),
      bars: summary.days.map((day, index) => ({
        date: shortDate(day.date),
        share: max > 0 ? (values[index] ?? 0) / max : 0,
        value: formatRecorded(day.amount, unit),
      })),
    },
    models: {
      title: unit === "usd" ? m.settingsUsageModelsUsd() : m.settingsUsageModelsTokens(),
      rows: sortedModels(summary.models, unit).map((model) => ({
        id: model.id,
        name: modelName(model),
        line: modelLine(model, unit),
        value: formatAmount(model.amount, unit),
      })),
    },
    where: {
      title: m.settingsUsageWhereHeading(),
      legend: m.settingsUsageWhereLegend(),
      rows: [
        ...(where.firstmate
          ? [
              {
                id: "firstmate",
                name: SCOPE_WORDS.firstmate,
                value: formatRecorded(where.firstmate, unit),
                depth: 0 as const,
              },
            ]
          : []),
        ...where.projects.flatMap((project) => [
          {
            id: `project:${project.key}`,
            name: project.name,
            value: formatAmount(project.amount, unit),
            depth: 0 as const,
          },
          ...project.kinds.map((kind) => ({
            id: `project:${project.key}:${kind.key}`,
            name: kind.name,
            value: formatAmount(kind.amount, unit),
            depth: 1 as const,
          })),
        ]),
        ...(where.other
          ? [
              {
                id: "other",
                name: SCOPE_WORDS.other,
                value: formatAmount(where.other, unit),
                depth: 0 as const,
              },
            ]
          : []),
      ],
    },
    milestone: milestoneWords(summary.finishedEver),
    foot: PHONE_SETTINGS_WORDS.usageThere(home),
  };
}

/** The period and work the phone's Usage opens on, as the computer's does. */
export const PHONE_USAGE_QUERY = DEFAULT_USAGE_QUERY;

export type PhoneChoice = { value: string; label: string };

export type PhoneProject = {
  id: string;
  name: string;
  /**
   * The project of several repositories this row is one of (INF-4220): its
   * id, its name and its line, drawn once above its rows; absent for a
   * project of one.
   */
  group?: { id: string; name: string; line: string };
  /** How the project differs from a new one, in the row's own words; empty for none. */
  line: string;
  path?: string;
  personal: boolean;
  delivery: {
    title: string;
    description: string;
    /** The one thing a personal workspace says here, in place of a choice. */
    fixed?: string;
    value: string;
    choices: PhoneChoice[];
  };
  asks: { title: string; label: string; description: string; fixed: boolean; asksFirst: boolean };
  /**
   * Whether work that merges here on its own leaves a note
   * (docs/card-authoring.md, "Merge notes turned off"); absent for the
   * personal workspace and from a home that predates the setting. `info` is
   * what on and off do, behind the row's info mark.
   */
  mergeNotes?: { title: string; info: string; on: boolean };
  /**
   * Who answers its crewmates' decision cards (docs/fleet.md, "Decision
   * cards"); absent for the personal workspace, which always asks, and from a home that predates the setting.
   */
  decisionCards?: {
    title: string;
    description: string;
    /** What always waits for the captain, whatever the value. */
    consents: string;
    value: string;
    choices: PhoneChoice[];
  };
  rigor: {
    title: string;
    description: string;
    fixed?: string;
    value: string;
    choices: PhoneChoice[];
  };
  cost?: {
    title: string;
    description: string;
    value: "follow" | "amount" | "none";
    choices: PhoneChoice[];
    /** The amount Own amount starts from or holds, in estimated dollars. */
    usd: number;
    amountLabel: string;
    /** The amount's own button: the phone's number pad has no Return. */
    save: string;
  };
  notes: { text: string; warn: boolean }[];
};

export type PhoneProjects = {
  summary: string;
  projects: PhoneProject[];
  empty?: string;
  foot: string;
};

function costOf(limit: CostLimit | null | undefined): PhoneProject["cost"] {
  if (limit === undefined) return undefined;
  return {
    title: PROJECT_COST_WORDS.title,
    description: PROJECT_COST_WORDS.description,
    value: !limit ? "follow" : "usd" in limit ? "amount" : "none",
    choices: PROJECT_COST_WORDS.choices.map((choice) => ({ ...choice })),
    usd: limit && "usd" in limit ? limit.usd : COST_LIMIT_DEFAULT_USD,
    amountLabel: PROJECT_COST_WORDS.amount,
    save: PHONE_SETTINGS_WORDS.save,
  };
}

/** Settings → Projects on the phone: each project and the standing choices its row holds. */
export function projectsPage(input: {
  repos: RepoView[];
  /** The projects the repositories belong to (`inf:projects:list`); absent from an older phone. */
  projects?: ProjectView[];
  /** The projects folder, or null while it is unread. */
  folder: string | null;
  /** The computers that run work, or null where the first mate offers no Devices. */
  devices: DeviceSignIns[] | null;
  /** This computer's accounts, for the accounts each project may use; absent from an older phone. */
  accounts?: AccountView[];
  home: string;
}): PhoneProjects {
  const { repos, folder, devices, home } = input;
  // A project of several repositories is one group, named once above its rows (INF-4220).
  const entries = projectEntries(repos, input.projects ?? []);
  const groupOf = new Map<string, NonNullable<PhoneProject["group"]>>();
  for (const entry of entries)
    if (entry.kind === "several")
      for (const repo of entry.repos)
        groupOf.set(repo.id, {
          id: entry.project.id,
          name: entry.project.name,
          line: joinedRow([
            entry.project.key,
            m.settingsProjectsRepositoryCount({ count: entry.repos.length }),
          ]),
        });
  const projectOf = new Map<string, string>();
  for (const entry of entries)
    for (const repo of entry.kind === "one" ? [entry.repo] : entry.repos)
      if (entry.project) projectOf.set(repo.id, entry.project.id);
  const ordered = entries.flatMap((entry) => (entry.kind === "one" ? [entry.repo] : entry.repos));
  const projects = ordered.map((repo): PhoneProject => {
    const group = groupOf.get(repo.id);
    const personal = repo.kind === "personal";
    // As the computer's row: a project can be placed even before any computer is paired.
    const computers = devices?.length || repo.kind === "project" ? (devices ?? []) : null;
    const words = projectRowWords(repo, folder, computers ? runsOnWhere(repo, computers) : null);
    const cost = personal ? undefined : costOf(repo.costLimit);
    // A rigor the repository's own settings.json sets changes only in that file, as on the computer.
    // The project's Accounts row, read only, as the computer shows it once any account is limited.
    const projectId = projectOf.get(repo.id);
    const accounts =
      personal || !projectId
        ? undefined
        : projectAccountNames(input.accounts ?? [], devices ?? [], projectId);
    const rigorFromFile =
      repo.fileSettings?.settings.rigor !== undefined ? repo.fileSettings.commit : undefined;
    return {
      id: repo.id,
      name: repo.name,
      ...(group ? { group } : {}),
      line: words.join(" · "),
      ...(!personal && folder !== null && words.includes(PROJECT_ROW_WORDS.linked)
        ? { path: repo.path }
        : {}),
      personal,
      delivery: {
        title: PROJECT_POLICY_WORDS.deliveryTitle(personal),
        description: personal
          ? PROJECT_POLICY_WORDS.workspace
          : PROJECT_POLICY_WORDS.delivery(
              repo.batchesOffered !== false || repo.delivery === "queue-pr",
            ),
        ...(personal ? { fixed: PROJECT_ROW_WORDS.personal } : {}),
        value: repo.delivery,
        choices: personal
          ? []
          : projectDeliveryChoices(repo).map((value) => ({
              value,
              label: PROJECT_DELIVERY_WORDS[value],
            })),
      },
      asks: {
        title: AUTONOMY_SWITCH_NAME,
        label: repo.autonomy ? AUTONOMY_WORDS.putsInItself : AUTONOMY_WORDS.asksFirst,
        description: PROJECT_POLICY_WORDS.asks(personal, repo.autonomy),
        fixed: personal,
        asksFirst: !repo.autonomy,
      },
      ...(personal || repo.mergeNotes === undefined
        ? {}
        : {
            mergeNotes: {
              title: m.settingsProjectsMergeNotes(),
              info: m.settingsProjectsMergeNotesDescription(),
              on: repo.mergeNotes,
            },
          }),
      ...(personal || repo.decisionCards === undefined
        ? {}
        : {
            decisionCards: {
              title: DECISION_CARDS_WORDS.title,
              description: DECISION_CARDS_WORDS.description(decisionCardsOf(repo.decisionCards)),
              consents: DECISION_CARDS_WORDS.consents,
              value: decisionCardsOf(repo.decisionCards),
              choices: DECISION_CARDS.map((value) => ({
                value,
                label: DECISION_CARDS_WORDS.label(value),
              })),
            },
          }),
      rigor: {
        title: PROJECT_POLICY_WORDS.rigorTitle,
        description: rigorFromFile
          ? fileSettingWords(rigorFromFile)
          : PROJECT_POLICY_WORDS.rigor(personal),
        ...(personal
          ? { fixed: PROJECT_POLICY_WORDS.rigorNone }
          : rigorFromFile
            ? { fixed: RIGOR_LABELS[repo.rigor ?? "standard"] }
            : {}),
        value: repo.rigor ?? "standard",
        choices:
          personal || rigorFromFile
            ? []
            : (["quick", "standard", "reviewed"] as const).map((value) => ({
                value,
                label: RIGOR_WORDS[value],
              })),
      },
      ...(cost ? { cost } : {}),
      notes: personal
        ? []
        : [
            ...(accounts
              ? [
                  {
                    text:
                      accounts.length > 0
                        ? m.settingsProjectsAccountsLine({ accounts: formatList(accounts) })
                        : m.settingsProjectsAccountsNone(),
                    warn: accounts.length === 0,
                  },
                ]
              : []),
            ...(repo.batchesOffered !== false &&
            repo.origin &&
            repo.host &&
            !hostTakesBatches(repo.host)
              ? [{ text: batchNoHostWords(), warn: false }]
              : []),
          ],
    };
  });
  return {
    summary: projectsSummary(
      entries.map((entry) => (entry.kind === "one" ? entry.repo : (entry.repos[0] as RepoView))),
    ),
    projects,
    ...(repos.every((repo) => repo.kind === "personal")
      ? { empty: PHONE_SETTINGS_WORDS.noProjects(home) }
      : {}),
    foot: PHONE_SETTINGS_WORDS.projectsThere(home),
  };
}

export type PhoneRunbook = {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  /** Its mark: one with a reason to look at it, on, or off. */
  mark: DotTone;
  /** On or Off, as its page's state line says it. */
  state: string;
  /** What its one-line row says at its end: Off for one turned off, else nothing. */
  end?: string;
  error?: string;
  /** A project's runbook: the repository and commit it comes from. */
  from?: string;
  /** A project's runbook: what waits on the person, each its own line. */
  notes?: string[];
  /** A project's runbook: the commit of the change waiting for Apply, and the button's words. */
  apply?: { commit: string; label: string };
  /** An added runbook: its Update or Turn back on, and its Remove. */
  presses?: PhoneAddedPress[];
};

/** A press on an added runbook's row, by its record's id; `ask` is the question that comes first. */
export type PhoneAddedPress = {
  kind: "update" | "turn-on" | "remove";
  id: string;
  label: string;
  ask?: { question: string; confirm: string; keep: string };
  /** What an Update that changed nothing says. */
  refused?: string;
};

export type PhoneRunbooks = {
  summary: string;
  lead: string;
  /** Built-in, yours, then one group per project whose own files bring runbooks (`project-<id>`), as Android draws them. */
  groups: { id: string; label: string; empty?: string; books: PhoneRunbook[] }[];
  /** The Find field's words, with how many runbooks it looks through. */
  find: string;
  /**
   * The runbooks Find holds, in the desktop list's order: yours, built in, then each project's. Yours keeps its
   * place with `empty` while you have none; another group Find leaves empty is left out.
   */
  listed: (PhoneListGroup<PhoneRunbook> & { empty?: string })[];
  /** What stands in the list's place when Find holds none. */
  noMatch?: string;
  foot: string;
};

/** A project runbook's lines beside its row on the phone, in the order Settings shows them. */
function projectRunbookLines(
  project: ProjectRunbookView,
): Pick<PhoneRunbook, "from" | "notes" | "apply"> {
  const notes: string[] = [];
  if (project.asking) notes.push(m.settingsRunbooksProjectAsking());
  if (project.replaces) notes.push(m.settingsRunbooksProjectReplaces({ name: project.replaces }));
  if (project.panels?.length)
    notes.push(m.settingsRunbooksProjectPanels({ panels: formatList(project.panels) }));
  const waiting = project.waiting;
  if (waiting) {
    const commit = waiting.commit.slice(0, 7);
    notes.push(
      waiting.removed
        ? m.settingsRunbooksProjectRemoved({ commit })
        : waiting.more
          ? m.settingsRunbooksProjectAsksMore({ commit })
          : m.settingsRunbooksProjectWaiting({ commit }),
    );
    for (const file of waiting.files) {
      notes.push(
        file.change === "add"
          ? m.settingsRunbooksProjectFileAdded({ path: file.path })
          : file.change === "remove"
            ? m.settingsRunbooksProjectFileRemoved({ path: file.path })
            : m.settingsRunbooksProjectFileChanged({ path: file.path }),
      );
      if (file.before !== undefined) notes.push(`${m.projectFilesBefore()}\n${file.before}`);
      if (file.after !== undefined) notes.push(`${m.projectFilesAfter()}\n${file.after}`);
    }
  }
  return {
    from: project.commit
      ? m.settingsRunbooksProjectFrom({
          repository: project.repository.name,
          commit: project.commit.slice(0, 7),
        })
      : project.repository.name,
    ...(notes.length ? { notes } : {}),
    ...(waiting
      ? {
          apply: {
            commit: waiting.commit,
            label: waiting.more ? m.panelAllow() : m.projectFilesApply(),
          },
        }
      : {}),
  };
}

/** An added runbook's lines and presses on the phone, as its row on the computer has them. */
function addedLines(
  name: string,
  added: AddedItem,
): Pick<PhoneRunbook, "from" | "notes" | "error" | "presses"> {
  const line = addedStateLine(added);
  return {
    from: m.settingsAddedFrom(added),
    ...(line ? (added.stopped ? { error: line } : { notes: [line] }) : {}),
    presses: [
      ...(added.stopped
        ? [{ kind: "turn-on" as const, id: added.id, label: m.settingsAddedTurnOn() }]
        : added.update !== undefined
          ? [
              {
                kind: "update" as const,
                id: added.id,
                label: m.settingsAddedUpdate(),
                refused: m.settingsAddedUpdateFailed(),
              },
            ]
          : []),
      {
        kind: "remove",
        id: added.id,
        label: m.settingsRunbooksRemoveConfirm(),
        ask: {
          question: m.settingsRunbooksRemoveAsk({ name }),
          confirm: m.settingsRunbooksRemoveConfirm(),
          keep: m.settingsRunbooksRemoveKeep(),
        },
      },
    ],
  };
}

/** Settings → Runbooks on the phone: the built-in ones and the person's own, each with its switch. */
export function runbooksPage(input: {
  books: RunbookView[];
  home: string;
  find?: string;
}): PhoneRunbooks {
  const { books, home, find = "" } = input;
  const row = (book: RunbookView): PhoneRunbook =>
    withMark(book, {
      id: book.id,
      name: book.name,
      description: book.description,
      enabled: book.enabled,
      ...(book.added ? addedLines(runbookName(book), book.added) : {}),
      ...(book.error ? { error: book.error } : {}),
      // The phone's row has one line beside a runbook it cannot switch: the policy's words ride it.
      ...(book.policyOff && !book.error ? { error: m.settingsRunbooksPersonalPolicy() } : {}),
      ...(book.policyBlocked && !book.error ? { error: m.settingsRunbooksBlockedPolicy() } : {}),
      // The policy is the first mate's computer's, and a phone is never that computer, so it names it.
      ...(book.policyLocked && !book.error
        ? {
            error: hereAs(
              m.settingsPolicyRefused({
                setting: m.settingsPolicyRunbook({ name: runbookName(book) }),
              }),
              home,
            ),
          }
        : {}),
      ...(book.policyReplacedBy && !book.error
        ? { error: m.settingsRunbooksReplacedByPolicy({ name: book.policyReplacedBy }) }
        : {}),
      ...(book.project
        ? {
            ...projectRunbookLines(book.project),
            ...(book.project.policyOff && !book.error
              ? { error: m.settingsRunbooksProjectPolicy() }
              : {}),
          }
        : {}),
    });
  const builtin = books.filter((book) => book.source === "builtin");
  // A project's runbook carries no source; it has a group of its project's own.
  const yours = books.filter((book) => book.source !== "builtin" && !book.project);
  const projects = new Map<string, { label: string; project: string; books: RunbookView[] }>();
  for (const book of books) {
    if (!book.project) continue;
    const group = projects.get(book.project.id) ?? {
      label: m.settingsRunbooksFromProjectNamed({ project: book.project.name }),
      project: book.project.name,
      books: [],
    };
    group.books.push(book);
    projects.set(book.project.id, group);
  }
  const groups: (PhoneRunbooks["groups"][number] & { project?: string })[] = [
    { id: "builtin", label: m.settingsRunbooksBuiltIn(), books: builtin.map(row) },
    {
      id: "yours",
      label: m.settingsRunbooksYours(),
      ...(yours.length === 0 ? { empty: m.settingsRunbooksYoursEmpty() } : {}),
      books: yours.map(row),
    },
    ...[...projects.entries()].map(([id, group]) => ({
      id: `project-${id}`,
      label: group.label,
      project: group.project,
      books: group.books.map(row),
    })),
  ];
  const [builtinGroup, yoursGroup, ...projectGroups] = groups;
  const listed = [yoursGroup, builtinGroup, ...projectGroups].flatMap((group) => {
    if (!group) return [];
    // Find reads what the desktop's does: the name, the description and the project's name.
    const rows = group.books.filter((book) =>
      holdsEveryWord(find, book.name, book.description, group.project),
    );
    // Yours says where yours appear while you have none, unless Find is what empties it.
    const kept = rows.length > 0 || (group.empty !== undefined && !find.trim());
    return kept
      ? [
          {
            id: group.id,
            label: group.label,
            count: formatNumber(rows.length),
            rows,
            ...(group.empty ? { empty: group.empty } : {}),
          },
        ]
      : [];
  });
  return {
    summary: runbooksSummary(books),
    lead: PHONE_SETTINGS_WORDS.runbooksLead,
    groups: groups.map(({ project: _, ...group }) => group),
    find: m.settingsRunbooksFind({ count: books.length }),
    listed,
    ...(books.length > 0 && listed.every((group) => group.rows.length === 0)
      ? { noMatch: m.settingsRunbooksNoMatch() }
      : {}),
    foot: m.settingsRunbooksFolderRemote({ computer: home }),
  };
}

/**
 * A runbook's mark and state words, by the desktop's rule (RunbooksTab.tsx): one with an error or a policy that
 * blocks it is to look at, one that serves is on, and any other is off, with Off at its row's end.
 */
function withMark(
  view: RunbookView,
  book: Omit<PhoneRunbook, "mark" | "state" | "end">,
): PhoneRunbook {
  const serves = view.enabled && !view.policyOff && !view.policyBlocked && !view.project?.policyOff;
  const look = Boolean(view.error || view.policyBlocked);
  return {
    ...book,
    mark: look ? "warn" : serves ? "ok" : "ring",
    state: serves ? m.settingsRunbooksOn() : m.settingsRunbooksOff(),
    ...(look || serves ? {} : { end: m.settingsRunbooksOff() }),
  };
}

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
    return [m.taskStatusComputerOutOfReach({ computer: home }), age].filter(Boolean).join(" · ");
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
    ].join(" · "),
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
          .join(" · "),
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

/** Every page by the name the phone asks for it. */
export const PHONE_PAGES = {
  intelligence: intelligencePage,
  automation: automationPage,
  automationRule: automationRulePage,
  usage: usagePage,
  projects: projectsPage,
  runbooks: runbooksPage,
  programs: programsPage,
  program: programPage,
  features: featuresPage,
  feature: featurePage,
} as const;

export type PhonePageName = keyof typeof PHONE_PAGES;

/**
 * One page from the raw answers, both as JSON text: the whole seam between
 * the phone's Swift and this code. An unknown page or an input a function
 * cannot read throws, and the phone keeps the page it last drew.
 */
export function phonePage(name: string, input: string): string {
  const page = PHONE_PAGES[name as PhonePageName] as ((input: never) => unknown) | undefined;
  if (!page) throw new Error(`No Settings page is named ${name}`);
  return JSON.stringify(page(JSON.parse(input) as never));
}
