import { createHash, randomUUID } from "node:crypto";
import { type Card, FIRSTMATE_CARD_META } from "@shared/cards";
import { cardWordsMark, englishOf, type Said, said, saidMark } from "@shared/i18n/said";
import type { KnowledgeDirectionHeard } from "@shared/knowledge";
import {
  type GroupRule,
  groupScope,
  type ProjectGroupChange,
  type ProjectGroupChanged,
  type ProjectGroupPreview,
  type ProjectGroupRecord,
  type ProjectGroupRef,
  type ProjectGroupsView,
  RULE_SHIFTS,
  type RuleShift,
  scopeGroup,
  shiftWords,
} from "@shared/projectGroups";
import { groupIconKey } from "@shared/projectIcon";
import type { OwnerRecords, ProjectOrganization } from "@shared/projectOrganizations";
import { escapeCardText } from "../orchestrator/cardText";
import type { ProjectRecord, ProjectStore } from "../storage/projectStore";
import type { RepoRegistry } from "./repoRegistry";
import { namesSaid, type RepositoryMove } from "./repositoryMove";

/** A current rule kept for a group, as `StandingDirections.keptForGroups` reads it. */
export type KeptRule = GroupRule & { scope: string; revision: number };

/**
 * How a project reads the rules of the groups it is in: a group it is not in
 * has no entry, `false` reads them with no permission counting, and `true`
 * reads them with any permission counting.
 */
type Reading = Map<string, boolean>;
type Records = readonly ProjectGroupRecord[];
type HostCard = Omit<Card, "author" | "priority" | "status" | "createdAt" | "replies">;

/** What waits for the person about one project, told apart by whether it joined or left. */
type Ask = {
  kind: "joined" | "left";
  project: ProjectRecord;
  groups: ProjectGroupRecord[];
  organization: string;
  rules: GroupRule[];
  after: ProjectGroupRecord[];
  digest: string;
};

const OFFER = "group:";
const cardIdOf = (kind: Ask["kind"], projectId: string) =>
  `card-project-group-${kind}-${projectId}`;

/**
 * The project groups the person makes (docs/crew-orbits.md, "Project
 * groups"): the one writer of the saved groups, and the one answer to which
 * groups a project is in, which of them Home rings it in, and whether a
 * rule's permission counts for it there. No change that moves who reads a
 * rule goes through unseen: a change carries what the person saw or said, and
 * a project an organization brings or loses waits on a card of its own.
 */
export class ProjectGroups {
  constructor(
    private readonly options: {
      projects: Pick<ProjectStore, "list" | "get" | "byKey" | "repositoriesOf" | "icons">;
      repos: Pick<RepoRegistry, "list">;
      store: {
        getProjectGroups(): ProjectGroupRecord[] | undefined;
        setProjectGroups(records: ProjectGroupRecord[]): void;
        getProjectOwners(): OwnerRecords;
      };
      organizationOf: (projectId: string) => ProjectOrganization | undefined;
      /** The organization a repository alone would give a project. */
      organizationOfRepository: (repoId: string) => ProjectOrganization | undefined;
      /** The current rules kept for any group; undefined while Knowledge cannot be read. */
      rules: () => KeptRule[] | undefined;
      /** Who is in a group changed: whoever reads rules or draws the groups reads again. */
      changed: () => void;
      card: (id: string) => Card | undefined;
      raise: (card: HostCard) => void;
      withdraw: (id: string, reason: string) => void;
      /** One line in the feed for what a card's answer did. */
      note: (line: Said, outcome: "applied" | "not-now") => void;
      now?: () => number;
      newId?: () => string;
    },
  ) {}

  /**
   * Once, at the first start that keeps groups: each organization the app
   * already grouped becomes a group with its id, its name and its projects,
   * all confirmed, so everything it held counts as before. Nothing that
   * comes later makes a group by itself.
   */
  carry(): void {
    if (this.options.store.getProjectGroups()) return;
    const at = this.now();
    const projects = this.own();
    // While Knowledge cannot be read, any organization may hold a rule, so none is left behind.
    const rules = this.options.rules();
    const held = new Set(rules?.map((rule) => scopeGroup(rule.scope)));
    this.options.store.setProjectGroups(
      Object.entries(this.options.store.getProjectOwners()).flatMap(([id, owner]) => {
        if (owner.kind !== "organization") return [];
        const members = projects.filter(({ id: each }) => this.organizationId(each) === id);
        if (rules && !members.length && !held.has(id)) return [];
        return [
          {
            id,
            name: owner.name ?? owner.login,
            projects: [],
            organizations: [id],
            groups: [],
            joined: members.map((project) => ({
              id: project.id,
              organization: id,
              at,
              state: "confirmed" as const,
            })),
          },
        ];
      }),
    );
  }

  /** Every group a rule can be kept for, by the scope it is saved under. */
  scopes(): { scope: string; name: string }[] {
    return this.records()
      .flatMap(({ id, name }) => {
        const scope = groupScope(id);
        return scope ? [{ scope, name }] : [];
      })
      .sort((a, b) => a.name.localeCompare(b.name) || (a.scope < b.scope ? -1 : 1));
  }

  nameOf(id: string): string {
    const group = this.records().find((each) => each.id === id);
    if (!group) throw new Error("That project group is not here.");
    return group.name;
  }

  /** The groups whose rules a project reads, by scope, and whether a permission in them counts for it. */
  readingOf(projectId: string): Map<string, boolean> {
    const found = new Map<string, boolean>();
    for (const [id, counts] of reading(this.records(), projectId, this.organizationId(projectId))) {
      const scope = groupScope(id);
      if (scope) found.set(scope, counts);
    }
    return found;
  }

  /**
   * The one group Home rings a project in. Of the groups that hold it
   * directly, one around another gives way to the group inside, and then the
   * first it joined wins.
   */
  ringOf(projectId: string): ProjectGroupRef | undefined {
    const records = this.records();
    const organization = this.organizationId(projectId);
    const direct = records.filter((group) => holds(group, projectId, organization));
    const joinedAt = (group: ProjectGroupRecord) =>
      Math.min(
        ...[...group.projects, ...group.joined]
          .filter((entry) => entry.id === projectId)
          .map((entry) => entry.at),
      );
    const [ring] = direct
      .filter((group) => !direct.some((other) => inside(records, group.id).has(other.id)))
      .sort((a, b) => joinedAt(a) - joinedAt(b) || records.indexOf(a) - records.indexOf(b));
    return ring && { id: ring.id, name: ring.name };
  }

  /** What Settings and the first mate read. */
  view(): ProjectGroupsView {
    const records = this.records();
    const rules = this.options.rules() ?? [];
    const projects = this.own().map((project) => ({
      project,
      organization: this.organizationId(project.id),
    }));
    const owners = this.options.store.getProjectOwners();
    const icons = this.options.projects.icons.hashes();
    return {
      groups: records.map((group) => {
        const scope = groupScope(group.id);
        const icon = icons.get(groupIconKey(group.id));
        return {
          id: group.id,
          name: group.name,
          projects: group.projects.map((entry) => entry.id),
          organizations: group.organizations,
          groups: group.groups,
          members: projects.flatMap(({ project, organization }) => {
            const counts = reading(records, project.id, organization).get(group.id);
            if (counts === undefined) return [];
            const byHand = group.projects.some((entry) => entry.id === project.id);
            const direct = holds(group, project.id, organization);
            return [
              {
                id: project.id,
                through: byHand
                  ? ("hand" as const)
                  : direct
                    ? ("organization" as const)
                    : ("group" as const),
                counts,
                ...(direct && !byHand && !brings(group, organization)
                  ? { left: true as const }
                  : {}),
              },
            ];
          }),
          rules: rules
            .filter((rule) => rule.scope === scope)
            .map(({ id, title }) => ({ id, title })),
          ...(scope ? { scope } : {}),
          ...(icon ? { icon } : {}),
        };
      }),
      organizations: Object.entries(owners)
        .filter(([, owner]) => owner.kind === "organization")
        .map(([id, owner]) => ({
          id,
          name: owner.login,
          projects: projects
            .filter(({ organization }) => organization === id)
            .map(({ project }) => project.id),
        }))
        .filter(
          (organization) =>
            organization.projects.length > 0 ||
            records.some((group) => group.organizations.includes(organization.id)),
        )
        .sort((a, b) => a.name.localeCompare(b.name)),
      projects: projects
        .map(({ project: { id, key, name } }) => ({ id, key, name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  /** What a change would do to who reads which rules, before anything is saved. */
  preview(change: ProjectGroupChange): ProjectGroupPreview {
    const { shifts, digest } = this.plan(change);
    return { shifts, digest };
  }

  /**
   * Save one change. The window sends the digest of what the person was
   * shown, and a change to rules' readers that is not the one shown saves
   * nothing. The first mate's change to a group rules rest on carries where
   * the person's own words or click for it were heard.
   */
  change(
    change: ProjectGroupChange,
    authority: { heard?: KnowledgeDirectionHeard; shown?: string } = {},
  ): ProjectGroupChanged {
    const { after, group, was, shifts, digest, guards } = this.plan(change);
    // i18n-exempt: refusals the first mate reads; Settings asks again itself when what it showed is stale
    if (shifts.length && authority.heard?.from === "window" && authority.shown !== digest)
      throw new Error(
        "The directions or projects changed since they were shown. Look again, then save.",
      );
    if (guards.length && !authority.heard)
      throw new Error(
        // i18n-exempt: a refusal served to the first mate
        `Nothing was saved: ${was ?? group.name} holds directions (${guards.map((rule) => rule.title).join("; ")}), or a group around it does, so it changes only on the captain's own words or click. Cite where they were heard with from.${shifts.length ? ` This change: ${shiftWords(shifts)}.` : ""}`,
      );
    this.options.store.setProjectGroups(after);
    if (change.op === "remove") this.options.projects.icons.forget(groupIconKey(group.id));
    this.reconcile();
    this.options.changed();
    return {
      op: change.op,
      id: group.id,
      name: group.name,
      ...(was !== undefined && was !== group.name ? { was } : {}),
      shifts,
    };
  }

  /**
   * Bring the saved groups up to what the projects are now, and the cards up
   * to what waits for the person. It runs at start and whenever projects,
   * organizations, rules or groups change. While Knowledge cannot be read
   * nothing moves, since what a project would lose is unknown.
   */
  reconcile(): void {
    const rules = this.options.rules();
    if (!rules) return;
    const before = this.records();
    const own = this.own();
    const organizations = new Map(own.map(({ id }) => [id, this.organizationId(id)]));
    let records = before.map((group): ProjectGroupRecord => {
      const byHand = new Set(group.projects.map((entry) => entry.id));
      const joined = group.joined
        // One the person also added by hand no longer rests on an organization it left.
        .filter(
          (entry) =>
            organizations.has(entry.id) &&
            (!byHand.has(entry.id) || brings(group, organizations.get(entry.id))),
        )
        .map((entry) => {
          const organization = organizations.get(entry.id);
          return {
            ...entry,
            ...(organization && brings(group, organization) ? { organization } : {}),
            ...(byHand.has(entry.id) ? { state: "confirmed" as const } : {}),
          };
        });
      for (const [id, organization] of organizations)
        if (organization && brings(group, organization) && !joined.some((entry) => entry.id === id))
          joined.push({
            id,
            organization,
            at: this.now(),
            state: byHand.has(id) ? "confirmed" : "new",
          });
      return {
        ...group,
        projects: group.projects.filter((entry) => organizations.has(entry.id)),
        joined,
      };
    });
    const asks: Ask[] = [];
    for (const project of own) {
      const left = this.left(records, project, rules);
      // Leaving costs it no rule, so there is nothing to ask.
      if (left && !left.rules.length) records = left.after;
      else if (left) asks.push(left);
      const joined = this.joined(records, project, rules);
      if (joined?.rules.length) asks.push(joined);
    }
    const moved = JSON.stringify(records) !== JSON.stringify(before);
    if (moved) this.options.store.setProjectGroups(records);
    for (const ask of asks) this.raise(ask);
    const asked = new Set(asks.map((ask) => cardIdOf(ask.kind, ask.project.id)));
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

  /** The person's click on a joined or left card; one asked about something that has moved since changes nothing. */
  answer(arg: string, apply: boolean): void {
    const [kind, projectId, digest] = arg.slice(OFFER.length).split(" ");
    const rules = this.options.rules();
    const project = projectId ? this.options.projects.get(projectId) : undefined;
    if (!rules || !project) return;
    const records = this.records();
    const ask =
      kind === "left" ? this.left(records, project, rules) : this.joined(records, project, rules);
    if (!ask || ask.digest !== digest) {
      this.reconcile();
      return;
    }
    const named = new Set(ask.groups.map((group) => group.id));
    const at = this.now();
    const after = apply
      ? ask.after
      : records.map((group): ProjectGroupRecord => {
          if (!named.has(group.id)) return group;
          return ask.kind === "left"
            ? {
                ...group,
                projects: [...group.projects, { id: project.id, at }],
                joined: group.joined.filter((entry) => entry.id !== project.id),
              }
            : {
                ...group,
                joined: group.joined.map((entry) =>
                  entry.id === project.id ? { ...entry, state: "not-now" as const } : entry,
                ),
              };
        });
    this.options.store.setProjectGroups(after);
    const fills = {
      project: project.name,
      group: namesSaid(ask.groups.map((group) => group.name)),
      count: ask.rules.length,
      rules: ask.rules.map((rule) => rule.title).join("; "),
    };
    this.options.note(
      ask.kind === "joined"
        ? apply
          ? said("projectsGroupJoinedCounts", fills)
          : said("projectsGroupJoinedLater", fills)
        : apply
          ? said("projectsGroupLeftOut", fills)
          : said("projectsGroupLeftKept", fills),
      apply ? "applied" : "not-now",
    );
    this.reconcile();
    this.options.changed();
  }

  /** What moving repositories between projects does to the group rules their tasks read. */
  previewMove(move: RepositoryMove): ProjectGroupPreview {
    const records = this.records();
    const kept = this.options.rules();
    // While Knowledge cannot be read, any group may hold a rule.
    const rules =
      kept ??
      records.map(({ id, name }) => ({
        id,
        title: name,
        scope: groupScope(id) ?? "",
        revision: 0,
      }));
    const moving = new Set(move.repos.map((repo) => repo.id));
    const added = this.options.repos.list().map((repo) => repo.id);
    const [first] = this.options.projects
      .repositoriesOf(move.target.id)
      .map((repo) => repo.id)
      .concat(...moving)
      .sort((a, b) => added.indexOf(a) - added.indexOf(b));
    // The oldest repository names a project's organization, so an older one moving in renames it.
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
        "Knowledge could not be read, so nothing can move between project groups now.",
      );
    const moved = new Set(shifts.flatMap((shift) => shift.rules.map((rule) => rule.id)));
    return { shifts, digest: digestOf({ shifts, rules: rules.filter(({ id }) => moved.has(id)) }) };
  }

  private plan(change: ProjectGroupChange): {
    after: ProjectGroupRecord[];
    group: ProjectGroupRecord;
    was: string | undefined;
    shifts: RuleShift[];
    digest: string;
    /** The rules this change could reach, so it needs the person: those of the group and every group around it. */
    guards: KeptRule[];
  } {
    const rules = this.options.rules();
    // i18n-exempt: a refusal both the first mate and Settings show whole, as Knowledge's own are
    if (!rules) throw new Error("Knowledge could not be read, so no group can change now.");
    const before = this.records();
    const previous =
      change.op === "add" ? undefined : before.find((group) => group.id === change.id);
    if (change.op !== "add" && !previous) throw new Error("That project group is not here.");
    const at = this.now();
    const own = this.own();
    let group: ProjectGroupRecord;
    let after: ProjectGroupRecord[];
    if (change.op === "remove") {
      group = previous as ProjectGroupRecord;
      const kept = rules.filter((rule) => rule.scope === groupScope(group.id));
      if (kept.length)
        throw new Error(
          `${group.name} still holds ${kept.length === 1 ? "a direction" : `${kept.length} directions`}: ${kept.map((rule) => rule.title).join("; ")}. Move or retire ${kept.length === 1 ? "it" : "them"} first.`,
        );
      after = before
        .filter((each) => each !== group)
        .map((each) => ({ ...each, groups: each.groups.filter((id) => id !== group.id) }));
    } else {
      const base: ProjectGroupRecord = previous ?? {
        id: this.freshId(before),
        name: "",
        projects: [],
        organizations: [],
        groups: [],
        joined: [],
      };
      const name = change.name ?? base.name;
      const alike = before.find(
        (each) => each !== previous && each.name.toLowerCase() === name.toLowerCase(),
      );
      if (alike && name !== base.name)
        throw new Error(`Another project group is called ${alike.name}.`);
      const projects = change.projects
        ? [...new Set(change.projects.map((ref) => this.ownProject(own, ref).id))].map((id) => ({
            id,
            at: [...base.projects, ...base.joined].find((entry) => entry.id === id)?.at ?? at,
          }))
        : base.projects;
      const organizations = change.organizations
        ? [...new Set(change.organizations.map((id) => this.organization(base, id)))]
        : base.organizations;
      const inner = change.groups ? [...new Set(change.groups)] : base.groups;
      for (const id of inner)
        if (!before.some((each) => each.id === id))
          throw new Error("That project group is not here.");
      const byHand = new Set([...base.projects, ...projects].map((entry) => entry.id));
      group = {
        id: base.id,
        name,
        projects,
        organizations,
        groups: inner,
        joined: [
          ...base.joined
            .filter(
              (entry) =>
                organizations.includes(entry.organization) &&
                (!byHand.has(entry.id) ||
                  organizations.includes(this.organizationId(entry.id) ?? "")),
            )
            .map((entry) =>
              byHand.has(entry.id) ? { ...entry, state: "confirmed" as const } : entry,
            ),
          // An organization added here was shown with its projects, so this change confirms them.
          ...own.flatMap(({ id }) => {
            const organization = this.organizationId(id);
            return organization &&
              organizations.includes(organization) &&
              !base.organizations.includes(organization) &&
              !base.joined.some(
                (entry) => entry.id === id && organizations.includes(entry.organization),
              )
              ? [{ id, organization, at, state: "confirmed" as const }]
              : [];
          }),
        ],
      };
      after = previous
        ? before.map((each) => (each === previous ? group : each))
        : [...before, group];
      if (inside(after, group.id).has(group.id))
        throw new Error(`${group.name} would then be inside itself.`);
    }
    const shifts = joinShifts(
      own.flatMap((project) => {
        const organization = this.organizationId(project.id);
        return shiftsOf(
          project,
          reading(before, project.id, organization),
          reading(after, project.id, organization),
          rules,
        );
      }),
    );
    const reached = new Set([group.id, ...around(before, group.id), ...around(after, group.id)]);
    const moved = new Set(shifts.flatMap((shift) => shift.rules.map((rule) => rule.id)));
    return {
      after,
      group,
      was: previous?.name,
      shifts,
      // A name moves no reader, and the window lists the rules without the one being typed.
      digest: digestOf({ change: { ...change, name: undefined }, before, shifts, rules }),
      guards: rules.filter(
        (rule) => moved.has(rule.id) || reached.has(scopeGroup(rule.scope) ?? ""),
      ),
    };
  }

  /** The projects a group brought in through an organization they have since left. */
  private left(records: Records, project: ProjectRecord, rules: readonly KeptRule[]) {
    const organization = this.organizationId(project.id);
    const groups = records.filter(
      (group) =>
        !brings(group, organization) &&
        !group.projects.some((entry) => entry.id === project.id) &&
        group.joined.some((entry) => entry.id === project.id),
    );
    return this.ask("left", records, project, groups, rules, (group) => ({
      ...group,
      joined: group.joined.filter((entry) => entry.id !== project.id),
    }));
  }

  /** The groups an organization brought a project into that the person has not answered for. */
  private joined(records: Records, project: ProjectRecord, rules: readonly KeptRule[]) {
    const organization = this.organizationId(project.id);
    const groups = records.filter(
      (group) =>
        brings(group, organization) &&
        group.joined.some((entry) => entry.id === project.id && entry.state === "new"),
    );
    return this.ask("joined", records, project, groups, rules, (group) => ({
      ...group,
      joined: group.joined.map((entry) =>
        entry.id === project.id ? { ...entry, state: "confirmed" as const } : entry,
      ),
    }));
  }

  private ask(
    kind: Ask["kind"],
    records: Records,
    project: ProjectRecord,
    groups: ProjectGroupRecord[],
    rules: readonly KeptRule[],
    applied: (group: ProjectGroupRecord) => ProjectGroupRecord,
  ): Ask | undefined {
    if (!groups.length) return undefined;
    const now = this.organizationId(project.id);
    const after = records.map((group) => (groups.includes(group) ? applied(group) : group));
    const shifts = shiftsOf(
      project,
      reading(records, project.id, now),
      reading(after, project.id, now),
      rules,
    );
    const brought = groups[0]?.joined.find((entry) => entry.id === project.id)?.organization ?? "";
    const moved = shifts.flatMap((shift) => shift.rules);
    return {
      kind,
      project,
      groups,
      organization: this.options.store.getProjectOwners()[brought]?.login ?? brought,
      rules: moved,
      after,
      digest: digestOf({ kind, groups: groups.map((group) => group.id), shifts, rules }),
    };
  }

  private raise(ask: Ask): void {
    const id = cardIdOf(ask.kind, ask.project.id);
    const arg = `${OFFER}${ask.kind} ${ask.project.id} ${ask.digest}`;
    const standing = this.options.card(id)?.actions?.[0]?.effect;
    // A card already asking exactly this stays as it is, with any reply under it.
    if (standing?.kind === "host" && "arg" in standing && standing.arg === arg) return;
    const fills = {
      project: ask.project.name,
      group: namesSaid(ask.groups.map((group) => group.name)),
      organization: ask.organization,
      count: ask.rules.length,
    };
    const words =
      ask.kind === "joined"
        ? {
            title: said("projectsGroupJoinedTitle", fills),
            lead: said("projectsGroupJoinedLead", fills),
            choices: said("projectsGroupJoinedChoices"),
            apply: said("projectsGroupJoinedApply"),
            decline: said("projectsMoveNotNow"),
          }
        : {
            title: said("projectsGroupLeftTitle", fills),
            lead: said("projectsGroupLeftLead", fills),
            choices: said("projectsGroupLeftChoices"),
            apply: said("projectsGroupLeftApply"),
            decline: said("projectsGroupLeftKeep"),
          };
    this.options.raise({
      id,
      title: englishOf(words.title),
      meta: FIRSTMATE_CARD_META,
      body: `${cardWordsMark([words.title, words.apply, words.decline])}${saidMark(words.lead, "p")}<ul>${ask.rules
        .map((rule) => `<li>${escapeCardText(rule.title)}</li>`)
        .join("")}</ul>${saidMark(words.choices, "p")}`,
      actions: [
        {
          id: `apply-${ask.digest}`,
          label: englishOf(words.apply),
          default: true,
          variant: "primary",
          effect: { kind: "host", op: "apply-project-change", arg },
        },
        {
          id: `decline-${ask.digest}`,
          label: englishOf(words.decline),
          variant: "ghost",
          effect: { kind: "host", op: "decline-project-change", arg },
        },
      ],
    });
  }

  private records(): ProjectGroupRecord[] {
    return this.options.store.getProjectGroups() ?? [];
  }

  /** The projects a group may hold: the person's own, never Scratch, the personal workspace or a removed one. */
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

  private ownProject(own: readonly ProjectRecord[], ref: string): ProjectRecord {
    const project = own.find(
      (each) => each.id === ref || each.key.toLowerCase() === ref.toLowerCase(),
    );
    if (!project)
      throw new Error(
        `No project ${ref} can join a group. Scratch, the personal workspace and removed projects never do.`,
      );
    return project;
  }

  private organization(base: ProjectGroupRecord, ref: string): string {
    const id = ref.toLowerCase();
    if (
      this.options.store.getProjectOwners()[id]?.kind !== "organization" &&
      !base.organizations.includes(id)
    )
      throw new Error("No project on your list belongs to that organization.");
    return id;
  }

  private organizationId(projectId: string): string | undefined {
    return this.options.organizationOf(projectId)?.id;
  }

  private freshId(records: Records): string {
    let id = "";
    do id = this.options.newId?.() ?? randomUUID().slice(0, 8);
    while (records.some((group) => group.id === id));
    return id;
  }

  private now(): number {
    return (this.options.now ?? Date.now)();
  }
}

/** Whether one of the group's organizations is the project's now. */
function brings(group: ProjectGroupRecord, organization: string | undefined): boolean {
  return organization !== undefined && group.organizations.includes(organization);
}

/** Whether the group itself holds the project, not only through a group inside it. */
function holds(group: ProjectGroupRecord, projectId: string, organization: string | undefined) {
  return (
    brings(group, organization) ||
    [...group.projects, ...group.joined].some((entry) => entry.id === projectId)
  );
}

/** Every group inside one, however deep; itself too only when the groups loop. */
function inside(records: Records, id: string): Set<string> {
  const found = new Set<string>();
  const open = [id];
  for (let next = open.pop(); next !== undefined; next = open.pop())
    for (const child of records.find((group) => group.id === next)?.groups ?? [])
      if (!found.has(child)) {
        found.add(child);
        open.push(child);
      }
  return found;
}

function around(records: Records, id: string): string[] {
  return records.filter((group) => inside(records, group.id).has(id)).map((group) => group.id);
}

/** The groups a project reads the rules of. A yes given in one group holds in every group around it. */
function reading(records: Records, projectId: string, organization: string | undefined): Reading {
  const found: Reading = new Map();
  for (const group of records) {
    if (!holds(group, projectId, organization)) continue;
    const counts =
      group.projects.some((entry) => entry.id === projectId) ||
      group.joined.some((entry) => entry.id === projectId && entry.state === "confirmed");
    for (const id of [group.id, ...around(records, group.id)])
      found.set(id, counts || found.get(id) === true);
  }
  return found;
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
