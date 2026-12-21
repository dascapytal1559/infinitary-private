import * as m from "@shared/i18n/messages.generated";
import {
  PROJECT_GROUP_NAME_MAX,
  type ProjectGroupChange,
  type ProjectGroupPreview,
  type ProjectGroupsView,
  type ProjectGroupView,
  type RuleShift,
} from "@shared/projectGroups";
import { groupIconKey, groupInitials } from "@shared/projectIcon";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Button, Input } from "../design";
import { FIRSTMATE_SELECT_STYLE } from "./GeneralTab";
import { groupWords } from "./ProjectGroupsBox";
import { ProjectIconRow } from "./ProjectIconRow";
import { MemberNames, RuleShifts, RuleTitles, useSlow } from "./RuleShifts";
import { ROW_GAP, SettingError } from "./settingRows";

type MemberList = "projects" | "organizations" | "groups";
type Edits = { name?: string } & Partial<Record<MemberList, string[]>>;

const LISTS: readonly MemberList[] = ["organizations", "groups", "projects"];
const alike = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

/** Every group inside one, however deep. */
function inside(view: ProjectGroupsView, id: string): Set<string> {
  const found = new Set<string>();
  const open = [id];
  for (let next = open.pop(); next !== undefined; next = open.pop())
    for (const child of view.groups.find((group) => group.id === next)?.groups ?? [])
      if (!found.has(child)) {
        found.add(child);
        open.push(child);
      }
  return found;
}

/**
 * One group's own page in Settings -> Projects (design skill
 * components/projects/ProjectGroups), or a new group's with no `group`. Its
 * name and members change as a draft; Save sends it all at once, under the
 * rules each project would start or stop reading.
 */
export function ProjectGroupPage({
  view,
  group,
  onBack,
  onDone,
}: {
  view: ProjectGroupsView;
  group: ProjectGroupView | undefined;
  onBack: () => void;
  /** Saved or deleted: the list comes back, at the group's line while it has one. */
  onDone: (id: string | null) => void;
}) {
  const [edits, setEdits] = useState<Edits>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const members = useRef<HTMLDivElement>(null);
  const name = (edits.name ?? group?.name ?? "").trim();
  const held = (list: MemberList) => edits[list] ?? group?.[list] ?? [];
  const changed: Edits = {
    ...(name && name !== group?.name ? { name } : {}),
    ...Object.fromEntries(
      LISTS.flatMap((list) =>
        edits[list] && !alike(edits[list], group?.[list] ?? []) ? [[list, edits[list]]] : [],
      ),
    ),
  };
  const change: ProjectGroupChange = group
    ? { op: "change", id: group.id, ...changed }
    : { op: "add", ...changed, name };
  const { name: _, ...lists } = changed;
  const preview = usePreview(group && Object.keys(lists).length ? { id: group.id, lists } : null);
  const slowPreview = useSlow(preview.busy);
  const slowSave = useSlow(saving);
  const taken = view.groups.some(
    (each) => each !== group && each.name.toLowerCase() === name.toLowerCase(),
  );
  const ready = name !== "" && !taken && Object.keys(changed).length > 0 && !preview.busy;

  const edit = (next: Edits) => {
    setError(null);
    setEdits((current) => ({ ...current, ...next }));
  };
  const add = (list: MemberList, id: string) => edit({ [list]: [...held(list), id] });
  const remove = (list: MemberList, id: string) => {
    // The pressed button goes with its row, so the keyboard goes on from what adds one.
    members.current?.querySelector<HTMLElement>("[data-group-add-choice]")?.focus();
    edit({ [list]: held(list).filter((each) => each !== id) });
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const saved = await window.infinitary.projects.changeGroup(change, preview.digest);
      onDone(saved.id);
    } catch (caught) {
      const stale = await preview.reread();
      if (stale) setError(m.settingsProjectsGroupStale());
      else setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSaving(false);
    }
  };

  const projectName = (id: string) => view.projects.find((each) => each.id === id)?.name ?? id;
  const names = (ids: readonly string[]) => ids.map(projectName).sort((a, b) => a.localeCompare(b));
  // A permission can wait only where a rule reaches: one of this group's or of a group around it.
  const ruled =
    group !== undefined &&
    view.groups.some(
      (each) =>
        each.rules.length > 0 && (each.id === group.id || inside(view, each.id).has(group.id)),
    );
  const waiting = ruled
    ? group.members.filter(
        (member) =>
          member.through === "organization" &&
          (member.left || !member.counts) &&
          !held("projects").includes(member.id),
      )
    : [];

  return (
    <div data-group-page={group?.id ?? "new"}>
      <Button
        variant="ghost"
        size="sm"
        data-project-back=""
        onClick={onBack}
        style={{ marginInlineStart: "calc(-1 * var(--space-3))", marginBottom: "var(--space-2)" }}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m15 6-6 6 6 6" />
        </svg>
        {m.settingsProjectsLabel()}
      </Button>
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          flexWrap: "wrap",
          gap: 12,
          marginBottom: ROW_GAP,
        }}
      >
        <h2
          style={{
            margin: 0,
            fontSize: "var(--text-md)",
            fontWeight: 500,
            color: "var(--fg-1)",
            overflowWrap: "anywhere",
          }}
        >
          {group?.name ?? m.settingsProjectsGroupNew()}
        </h2>
        {group && (
          <span
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: "var(--text-xs)",
              color: "var(--fg-3)",
            }}
          >
            {groupWords(group)}
          </span>
        )}
      </div>
      <GroupBox>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (ready && !saving) void save();
          }}
        >
          <GroupRow
            title={m.settingsProjectsName()}
            control={
              <Input
                aria-label={m.settingsProjectsGroupNameLabel()}
                maxLength={PROJECT_GROUP_NAME_MAX}
                value={edits.name ?? group?.name ?? ""}
                onChange={(event) => edit({ name: event.target.value })}
                style={{ width: 260 }}
              />
            }
          >
            {taken && <SettingError error={m.settingsProjectsGroupNameTaken()} />}
          </GroupRow>
          <div ref={members} data-group-members="">
            {held("organizations").map((id) => {
              const organization = view.organizations.find((each) => each.id === id);
              const label = organization?.name ?? id;
              return (
                <GroupRow
                  key={id}
                  member={id}
                  title={label}
                  description={m.settingsProjectsGroupOrganization({
                    count: organization?.projects.length ?? 0,
                  })}
                  control={<Remove name={label} onClick={() => remove("organizations", id)} />}
                >
                  <MemberNames names={names(organization?.projects ?? [])} />
                </GroupRow>
              );
            })}
            {held("groups").map((id) => {
              const inner = view.groups.find((each) => each.id === id);
              const label = inner?.name ?? id;
              return (
                <GroupRow
                  key={id}
                  member={id}
                  title={label}
                  description={m.settingsProjectsGroupInner({ count: inner?.members.length ?? 0 })}
                  control={<Remove name={label} onClick={() => remove("groups", id)} />}
                >
                  <MemberNames names={names(inner?.members.map((member) => member.id) ?? [])} />
                </GroupRow>
              );
            })}
            {held("projects").map((id) => (
              <GroupRow
                key={id}
                member={id}
                title={projectName(id)}
                description={
                  group?.projects.includes(id)
                    ? m.settingsProjectsGroupByHand()
                    : m.settingsProjectsGroupByHandNew()
                }
                control={<Remove name={projectName(id)} onClick={() => remove("projects", id)} />}
              />
            ))}
            {waiting.map((member) => (
              <GroupRow
                key={member.id}
                member={member.id}
                title={projectName(member.id)}
                description={
                  member.left ? m.settingsProjectsGroupLeft() : m.settingsProjectsGroupNotCounting()
                }
                control={
                  member.left ? null : (
                    <Button
                      variant="secondary"
                      size="sm"
                      aria-label={m.settingsProjectsGroupCountNamed({
                        project: projectName(member.id),
                      })}
                      onClick={() => add("projects", member.id)}
                    >
                      {m.projectsGroupJoinedApply()}
                    </Button>
                  )
                }
              />
            ))}
            <AddMember view={view} group={group} held={held} onAdd={add} />
          </div>
          <div
            aria-busy={slowPreview || undefined}
            inert={preview.busy}
            style={{ opacity: slowPreview ? 0.4 : 1 }}
          >
            {preview.shifts.length > 0 && <RuleShifts shifts={preview.shifts} />}
          </div>
          <SettingError error={error ?? preview.error} surface="project-group" />
          <div
            style={{
              display: "flex",
              justifyContent: "flex-end",
              gap: "var(--space-2)",
              marginTop: (error ?? preview.error) ? "var(--space-2)" : 0,
              padding: "var(--space-3) 0",
              borderTop: "1px solid var(--line-1)",
            }}
          >
            <Button variant="ghost" size="sm" disabled={saving} onClick={onBack}>
              {m.settingsProjectsFolderCancel()}
            </Button>
            <Button type="submit" size="sm" disabled={!ready || saving} pending={slowSave}>
              {m.settingsProjectsFolderSave()}
            </Button>
          </div>
        </form>
      </GroupBox>
      {group && (
        <>
          <GroupBox>
            <ProjectIconRow
              iconKey={groupIconKey(group.id)}
              name={group.name}
              letters={groupInitials(group.name)}
              hash={group.icon}
              description={m.settingsProjectsGroupIconDescription()}
            />
          </GroupBox>
          <GroupBox>
            <DeleteGroup group={group} onDeleted={() => onDone(null)} />
          </GroupBox>
        </>
      )}
    </div>
  );
}

const NO_SHIFTS: RuleShift[] = [];

/** What the draft's members would do to who reads which rules, read again at each change. */
function usePreview(ask: { id: string; lists: Omit<Edits, "name"> } | null) {
  const key = ask ? JSON.stringify(ask) : "";
  const [found, setFound] = useState<{
    key: string;
    shifts: RuleShift[];
    digest?: string;
    error: string | null;
  }>({ key: "", shifts: NO_SHIFTS, error: null });
  useEffect(() => {
    if (!key) {
      setFound({ key, shifts: NO_SHIFTS, error: null });
      return;
    }
    let live = true;
    readPreview(key).then(
      ({ shifts, digest }) => {
        if (live) setFound({ key, shifts, digest, error: null });
      },
      (caught: unknown) => {
        if (live)
          setFound({
            key,
            shifts: NO_SHIFTS,
            error: caught instanceof Error ? caught.message : String(caught),
          });
      },
    );
    return () => {
      live = false;
    };
  }, [key]);
  return {
    shifts: found.shifts,
    error: found.key === key ? found.error : null,
    busy: found.key !== key,
    /** Names the list on screen, so a save rests on what the person read and never on a newer one. */
    digest: found.digest,
    /** After a refused save: shows the list as it is now, and says whether it had moved. */
    reread: async (): Promise<boolean> => {
      if (!found.digest) return false;
      const now = await readPreview(key).catch(() => null);
      if (!now || now.digest === found.digest) return false;
      setFound({ key, ...now, error: null });
      return true;
    },
  };
}

function readPreview(key: string): Promise<ProjectGroupPreview> {
  const { id, lists } = JSON.parse(key) as { id: string; lists: Omit<Edits, "name"> };
  return window.infinitary.projects.previewGroups({ change: { op: "change", id, ...lists } });
}

function AddMember({
  view,
  group,
  held,
  onAdd,
}: {
  view: ProjectGroupsView;
  group: ProjectGroupView | undefined;
  held: (list: MemberList) => string[];
  onAdd: (list: MemberList, id: string) => void;
}) {
  const [chosen, setChosen] = useState("");
  const offered: { list: MemberList; label: string; choices: { id: string; name: string }[] }[] = [
    { list: "projects" as const, label: m.settingsProjectsLabel(), choices: view.projects },
    {
      list: "organizations" as const,
      label: m.settingsProjectsGroupOrganizations(),
      choices: view.organizations,
    },
    {
      list: "groups" as const,
      label: m.settingsProjectsGroups(),
      // A group around this one, or this one itself, would loop.
      choices: view.groups.filter(
        (each) => !group || (each.id !== group.id && !inside(view, each.id).has(group.id)),
      ),
    },
  ].map((kind) => ({
    ...kind,
    choices: kind.choices.filter((each) => !held(kind.list).includes(each.id)),
  }));
  const [list, id] = [chosen.slice(0, chosen.indexOf(" ")), chosen.slice(chosen.indexOf(" ") + 1)];
  const pick = offered.find((kind) => kind.list === list);
  const ready = pick?.choices.some((each) => each.id === id) === true;
  return (
    <GroupRow
      title={m.settingsProjectsGroupAddMember()}
      control={
        <span style={{ display: "flex", gap: "var(--space-2)", alignItems: "center" }}>
          <select
            data-group-add-choice=""
            aria-label={m.settingsProjectsGroupAddMember()}
            value={ready ? chosen : ""}
            onChange={(event) => setChosen(event.target.value)}
            style={FIRSTMATE_SELECT_STYLE}
          >
            <option value="">{m.settingsProjectsGroupChoose()}</option>
            {offered
              .filter((kind) => kind.choices.length > 0)
              .map((kind) => (
                <optgroup key={kind.list} label={kind.label}>
                  {kind.choices.map((each) => (
                    <option key={each.id} value={`${kind.list} ${each.id}`}>
                      {each.name}
                    </option>
                  ))}
                </optgroup>
              ))}
          </select>
          <Button
            variant="secondary"
            size="sm"
            data-group-add-member=""
            disabled={!ready}
            onClick={(event) => {
              if (!pick) return;
              onAdd(pick.list, id);
              setChosen("");
              // Add turns itself off, and the next choice is the select's.
              event.currentTarget.parentElement?.querySelector("select")?.focus();
            }}
          >
            {m.settingsProjectsGroupAddConfirm()}
          </Button>
        </span>
      }
    />
  );
}

function Remove({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-label={m.settingsProjectsGroupRemoveNamed({ name })}
      onClick={onClick}
    >
      {m.settingsProjectsRemoveConfirm()}
    </Button>
  );
}

/**
 * The last box of a group's page. A group that holds rules cannot be deleted,
 * so its rules are named there instead; otherwise the line turns into one
 * question with Cancel focused, naming any rule of a group around it that
 * its projects stop reading.
 */
function DeleteGroup({ group, onDeleted }: { group: ProjectGroupView; onDeleted: () => void }) {
  const [phase, setPhase] = useState<"rest" | "checking" | "asking" | "deleting">("rest");
  const [found, setFound] = useState<{ shifts: RuleShift[]; digest: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const slow = useSlow(phase === "checking" || phase === "deleting");
  const change: ProjectGroupChange = { op: "remove", id: group.id };
  const fail = (caught: unknown) => {
    setError(caught instanceof Error ? caught.message : String(caught));
    setPhase("rest");
  };
  const ask = () => {
    setError(null);
    setPhase("checking");
    window.infinitary.projects.previewGroups({ change }).then((next) => {
      setFound(next);
      setPhase("asking");
    }, fail);
  };
  const confirm = () => {
    if (!found) return;
    setPhase("deleting");
    window.infinitary.projects.changeGroup(change, found.digest).then(onDeleted, fail);
  };
  const holds = group.rules.length > 0;
  const asking = phase === "asking" || phase === "deleting";
  return (
    <GroupRow
      title={
        asking
          ? m.settingsProjectsGroupDeleteAsk({ group: group.name })
          : m.settingsProjectsGroupDelete()
      }
      description={
        holds
          ? m.settingsProjectsGroupDeleteHolds({ count: group.rules.length })
          : m.settingsProjectsGroupDeleteLine()
      }
      control={
        asking ? (
          <span style={{ display: "flex", gap: "var(--space-2)", flexShrink: 0 }}>
            <Button
              variant="secondary"
              size="sm"
              autoFocus
              disabled={phase === "deleting"}
              onClick={() => setPhase("rest")}
            >
              {m.settingsProjectsRemoveCancel()}
            </Button>
            <Button
              variant="danger"
              size="sm"
              disabled={phase === "deleting"}
              pending={slow}
              onClick={confirm}
            >
              {m.settingsProjectsGroupDeleteConfirm()}
            </Button>
          </span>
        ) : (
          <Button
            variant="danger"
            size="sm"
            data-group-delete=""
            disabled={holds || phase === "checking"}
            pending={slow}
            onClick={ask}
          >
            {m.settingsProjectsGroupDeleteConfirm()}
          </Button>
        )
      }
    >
      {holds && <RuleTitles rules={group.rules} />}
      {asking && found && found.shifts.length > 0 && <RuleShifts shifts={found.shifts} />}
      <SettingError error={error} surface="project-group-delete" />
    </GroupRow>
  );
}

function GroupBox({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        background: "var(--bg-1)",
        border: "1px solid var(--line-1)",
        borderRadius: "var(--radius-m)",
        padding: "0 18px",
        marginBottom: ROW_GAP,
      }}
    >
      {/* The first row's hairline would double the box's own edge. */}
      <div style={{ marginTop: -1 }}>{children}</div>
    </div>
  );
}

function GroupRow({
  title,
  description,
  control,
  member,
  children,
}: {
  title: string;
  description?: string;
  control: ReactNode;
  /** The id of the project, organization or group this row holds. */
  member?: string;
  /** What goes under the row's words, the width of the box. */
  children?: ReactNode;
}) {
  return (
    <div
      data-group-member={member}
      style={{ padding: "10px 0", borderTop: "1px solid var(--line-1)" }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div style={{ minWidth: 0, flex: "1 1 220px" }}>
          <div
            style={{
              fontSize: "var(--text-sm)",
              fontWeight: 500,
              color: "var(--fg-1)",
              overflowWrap: "anywhere",
            }}
          >
            {title}
          </div>
          {description && (
            <div style={{ fontSize: "var(--text-xs)", color: "var(--fg-3)" }}>{description}</div>
          )}
        </div>
        {control}
      </div>
      {children}
    </div>
  );
}
