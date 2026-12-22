import { createHash } from "node:crypto";
import { type Card, FIRSTMATE_CARD_META } from "@shared/cards";
import { cardWordsMark, englishOf, type Said, said, saidMark } from "@shared/i18n/said";
import {
  type GroupRule,
  groupScope,
  type ProjectGroupPreview,
  type ProjectGroupRecord,
  type ProjectGroupRef,
  RULE_SHIFTS,
  type RuleShift,
  scopeGroup,
} from "@shared/projectGroups";
import type { ProjectOrganization } from "@shared/projectOrganizations";
import { escapeCardText } from "../orchestrator/cardText";
import type { ProjectRecord, ProjectStore } from "../storage/projectStore";
import type { RepoRegistry } from "./repoRegistry";
import type { RepositoryMove } from "./repositoryMove";

/** A current rule kept for an organization, as `StandingDirections.keptForGroups` reads it. */
export type KeptRule = GroupRule & { scope: string; revision: number };

/**
 * How a project reads its organization's rules, by the organization's id:
 * outside one it has no entry, `false` reads them with no permission
 * counting, and `true` reads them with any permission counting.
 */
type Reading = Map<string, boolean>;
type Records = readonly ProjectGroupRecord[];
type HostCard = Omit<Card, "author" | "priority" | "status" | "createdAt" | "replies">;

/** A project an organization brought in, whose permissions wait for the person's answer. */
type Ask = {
  project: ProjectRecord;
  organization: ProjectOrganization;
  rules: GroupRule[];
  after: ProjectGroupRecord[];
  digest: string;
};

const OFFER = "group:";
// A card asking about a project that left its organization came from the
// groups made by hand; reconcile withdraws any still up.
const cardIdOf = (kind: "joined" | "left", projectId: string) =>
  `card-project-group-${kind}-${projectId}`;

/**
 * The project groups (docs/crew-orbits.md, "Project groups"): the projects
 * whose first repository's address names one GitHub owner. This is the one
 * answer to which group Home rings a project in and whether a rule kept for
 * its organization counts for it there, and the one writer of what the
 * person answered about each project an organization brought in. A project
 * that joins an organization holding rules reads them with no permission
 * counting until the person says yes on a card of its own.
 */
export class ProjectGroups {
  constructor(
    private readonly options: {
      projects: Pick<ProjectStore, "list" | "get" | "repositoriesOf">;
      repos: Pick<RepoRegistry, "list">;
      store: {
        getProjectGroups(): ProjectGroupRecord[] | undefined;
        setProjectGroups(records: ProjectGroupRecord[]): void;
      };
      organizationOf: (projectId: string) => ProjectOrganization | undefined;
      /** The organization a repository alone would give a project. */
      organizationOfRepository: (repoId: string) => ProjectOrganization | undefined;
      /** The current rules kept for any group; undefined while Knowledge cannot be read. */
      rules: () => KeptRule[] | undefined;
      /** Who reads an organization's rules changed: whoever reads rules or draws the groups reads again. */
      changed: () => void;
      card: (id: string) => Card | undefined;
      raise: (card: HostCard) => void;
      withdraw: (id: string, reason: string) => void;
      /** One line in the feed for what a card's answer did. */
      note: (line: Said, outcome: "applied" | "not-now") => void;
      now?: () => number;
    },
  ) {}

  /** Every organization a rule can be kept for, by the scope it is saved under. */
  scopes(): { scope: string; name: string }[] {
    const found = new Map<string, string>();
    for (const project of this.own()) {
      const organization = this.options.organizationOf(project.id);
      const scope = organization && groupScope(organization.id);
      if (organization && scope && !found.has(scope)) found.set(scope, organization.name);
    }
    return [...found]
      .map(([scope, name]) => ({ scope, name }))
      .sort((a, b) => a.name.localeCompare(b.name) || (a.scope < b.scope ? -1 : 1));
  }

  /** The organization whose rules a project reads, by scope, and whether a permission in them counts for it. */
  readingOf(projectId: string): Map<string, boolean> {
    const found = new Map<string, boolean>();
    for (const [id, counts] of reading(this.records(), projectId, this.organizationId(projectId))) {
      const scope = groupScope(id);
      if (scope) found.set(scope, counts);
    }
    return found;
  }

  /** The group Home rings a project in: its organization. */
  ringOf(projectId: string): ProjectGroupRef | undefined {
    const organization = this.options.organizationOf(projectId);
    return organization && { id: organization.id, name: organization.name };
  }

  /**
   * Bring what is kept up to what the projects are now, and the cards up to
   * what waits for the person. It runs at start and whenever projects,
   * sign-ins or rules change. While Knowledge cannot be read nothing moves,
   * since whether an organization holds a rule is unknown.
   */
  reconcile(): void {
    const rules = this.options.rules();
    if (!rules) return;
    const before = this.records();
    const own = this.own();
    const organizations = new Map(own.map(({ id }) => [id, this.organizationId(id)]));
    const held = new Set(rules.map((rule) => scopeGroup(rule.scope)));
    const records = new Map(
      before.map((record) => [
        record.id,
        // A project that left its organization no longer reads its rules, as an address naming another owner says.
        record.joined.filter((entry) => organizations.get(entry.id) === record.id),
      ]),
    );
    for (const [id, organization] of organizations) {
      if (!organization) continue;
      const joined = records.get(organization) ?? [];
      if (!joined.some((entry) => entry.id === id))
        joined.push({
          id,
          organization,
          at: this.now(),
          // Joining an organization that holds no rule hands out nothing to ask about.
          state: held.has(organization) ? "new" : "confirmed",
        });
      records.set(organization, joined);
    }
    const after = [...records]
      .filter(([, joined]) => joined.length > 0)
      .map(([id, joined]) => ({ id, joined }));
    const asks = own.flatMap((project) => this.joined(after, project, rules) ?? []);
    const moved = JSON.stringify(after) !== JSON.stringify(before);
    if (moved) this.options.store.setProjectGroups(after);
    for (const ask of asks) this.raise(ask);
    const asked = new Set(asks.map((ask) => cardIdOf("joined", ask.project.id)));
    for (const project of this.options.projects.list())
      for (const kind of ["joined", "left"] as const) {
        const id = cardIdOf(kind, project.id);
        if (!asked.has(id)) this.options.withdraw(id, "project-group-settled");
      }
    if (moved) this.options.changed();
  }

  static ownsOffer(arg: string | undefined): boolean {
    return arg?.startsWith(OFFER) === true;
  }

  /** The person's click on a joined card; one asked about something that has moved since changes nothing. */
  answer(arg: string, apply: boolean): void {
    const [kind, projectId, digest] = arg.slice(OFFER.length).split(" ");
    const rules = this.options.rules();
    const project = projectId ? this.options.projects.get(projectId) : undefined;
    if (!rules || !project) return;
    const records = this.records();
    const ask = kind === "joined" ? this.joined(records, project, rules) : undefined;
    if (!ask || ask.digest !== digest) {
      this.reconcile();
      return;
    }
    const after = apply
      ? ask.after
      : records.map((record) => ({
          ...record,
          joined: record.joined.map((entry) =>
            entry.id === project.id ? { ...entry, state: "not-now" as const } : entry,
          ),
        }));
    this.options.store.setProjectGroups(after);
    const fills = {
      project: project.name,
      group: ask.organization.name,
      count: ask.rules.length,
      rules: ask.rules.map((rule) => rule.title).join("; "),
    };
    this.options.note(
      apply ? said("projectsGroupJoinedCounts", fills) : said("projectsGroupJoinedLater", fills),
      apply ? "applied" : "not-now",
    );
    this.reconcile();
    this.options.changed();
  }

  /** What moving repositories between projects does to the organization rules their tasks read. */
  previewMove(move: RepositoryMove): ProjectGroupPreview {
    const records = this.records();
    const kept = this.options.rules();
    // While Knowledge cannot be read, any organization may hold a rule.
    const rules =
      kept ??
      records.map(({ id }) => ({ id, title: id, scope: groupScope(id) ?? "", revision: 0 }));
    const moving = new Set(move.repos.map((repo) => repo.id));
    const added = this.options.repos.list().map((repo) => repo.id);
    const [first] = this.options.projects
      .repositoriesOf(move.target.id)
      .map((repo) => repo.id)
      .concat(...moving)
      .sort((a, b) => added.indexOf(a) - added.indexOf(b));
    // The oldest repository names a project's organization, so an older one moving in changes it.
    const organization = first && this.options.organizationOfRepository(first)?.id;
    const after = reading(records, move.target.id, organization);
    const shifts = joinShifts(
      move.repos.flatMap((repo) =>
        shiftsOf(
          { id: repo.id, name: repo.name },
          reading(records, repo.from, this.organizationId(repo.from)),
          after,
          rules,
        ),
      ),
    );
    if (!kept && shifts.length)
      // i18n-exempt: a refusal both the first mate and Settings show whole, as Knowledge's own are
      throw new Error(
        "Knowledge could not be read, so nothing can move between organizations now.",
      );
    const shifted = new Set(shifts.flatMap((shift) => shift.rules.map((rule) => rule.id)));
    return {
      shifts,
      digest: digestOf({ shifts, rules: rules.filter(({ id }) => shifted.has(id)) }),
    };
  }

  /** The project's organization brought it in and holds rules, and the person has not answered. */
  private joined(
    records: Records,
    project: ProjectRecord,
    rules: readonly KeptRule[],
  ): Ask | undefined {
    const organization = this.options.organizationOf(project.id);
    if (!organization) return undefined;
    const record = records.find((each) => each.id === organization.id);
    if (record?.joined.find((entry) => entry.id === project.id)?.state !== "new") return undefined;
    const scope = groupScope(organization.id);
    const held = rules.filter((rule) => rule.scope === scope);
    if (!held.length) return undefined;
    return {
      project,
      organization,
      rules: held.map(({ id, title }) => ({ id, title })),
      after: records.map((each) =>
        each === record
          ? {
              ...each,
              joined: each.joined.map((entry) =>
                entry.id === project.id ? { ...entry, state: "confirmed" as const } : entry,
              ),
            }
          : each,
      ),
      digest: digestOf({ organization: organization.id, project: project.id, rules: held }),
    };
  }

  private raise(ask: Ask): void {
    const id = cardIdOf("joined", ask.project.id);
    const arg = `${OFFER}joined ${ask.project.id} ${ask.digest}`;
    const standing = this.options.card(id)?.actions?.[0]?.effect;
    // A card already asking exactly this stays as it is, with any reply under it.
    if (standing?.kind === "host" && "arg" in standing && standing.arg === arg) return;
    const fills = {
      project: ask.project.name,
      group: ask.organization.name,
      count: ask.rules.length,
    };
    const title = said("projectsGroupJoinedTitle", fills);
    const lead = said("projectsGroupJoinedLead", fills);
    const choices = said("projectsGroupJoinedChoices");
    const apply = said("projectsGroupJoinedApply");
    const decline = said("projectsMoveNotNow");
    this.options.raise({
      id,
      title: englishOf(title),
      meta: FIRSTMATE_CARD_META,
      body: `${cardWordsMark([title, apply, decline])}${saidMark(lead, "p")}<ul>${ask.rules
        .map((rule) => `<li>${escapeCardText(rule.title)}</li>`)
        .join("")}</ul>${saidMark(choices, "p")}`,
      actions: [
        {
          id: `apply-${ask.digest}`,
          label: englishOf(apply),
          default: true,
          variant: "primary",
          effect: { kind: "host", op: "apply-project-change", arg },
        },
        {
          id: `decline-${ask.digest}`,
          label: englishOf(decline),
          variant: "ghost",
          effect: { kind: "host", op: "decline-project-change", arg },
        },
      ],
    });
  }

  /** What is kept for each organization; a group a person once made by hand has no slash in its id and is left out. */
  private records(): ProjectGroupRecord[] {
    return (this.options.store.getProjectGroups() ?? []).filter((record) =>
      record.id.includes("/"),
    );
  }

  /** The projects an organization may hold: the person's own, never Scratch, the personal workspace or a removed one. */
  private own(): ProjectRecord[] {
    return this.options.projects
      .list()
      .filter(
        (project) =>
          project.kind === "repo" &&
          project.archivedAt === null &&
          this.options.projects.repositoriesOf(project.id)[0]?.kind === "project",
      );
  }

  private organizationId(projectId: string): string | undefined {
    return this.options.organizationOf(projectId)?.id;
  }

  private now(): number {
    return (this.options.now ?? Date.now)();
  }
}

/** The organization a project reads the rules of, and whether a yes there counts for it. */
function reading(records: Records, projectId: string, organization: string | undefined): Reading {
  if (organization === undefined) return new Map();
  const entry = records
    .find((record) => record.id === organization)
    ?.joined.find((each) => each.id === projectId);
  return new Map([[organization, entry?.state === "confirmed"]]);
}

function shiftsOf(
  project: { id: string; name: string },
  before: Reading,
  after: Reading,
  rules: readonly KeptRule[],
): RuleShift[] {
  const found = new Map<RuleShift["shift"], GroupRule[]>();
  for (const { id, title, scope } of rules) {
    const group = scopeGroup(scope) ?? "";
    const was = before.get(group);
    const now = after.get(group);
    if (was === now) continue;
    const shift =
      now === undefined
        ? "stops"
        : was === undefined
          ? now
            ? "starts"
            : "starts-reading"
          : now
            ? "counts"
            : "stops-counting";
    found.set(shift, [...(found.get(shift) ?? []), { id, title }]);
  }
  return [...found].map(([shift, moved]) => ({
    project: { id: project.id, name: project.name },
    shift,
    rules: moved,
  }));
}

/** Shifts in the order they are said: what starts first, what stops last. */
function joinShifts(shifts: RuleShift[]): RuleShift[] {
  return shifts.sort((a, b) => RULE_SHIFTS.indexOf(a.shift) - RULE_SHIFTS.indexOf(b.shift));
}

function digestOf(facts: { rules: readonly KeptRule[]; [fact: string]: unknown }): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        ...facts,
        rules: facts.rules.map(({ id, scope, revision }) => [id, scope, revision]),
      }),
    )
    .digest("hex")
    .slice(0, 24);
}
