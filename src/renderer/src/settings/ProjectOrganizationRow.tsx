import * as m from "@shared/i18n/messages.generated";
import { ORGANIZATION_NAME_MAX, type ProjectOrganization } from "@shared/projectOrganizations";
import { useEffect, useState } from "react";
import { Button, Input } from "../design";
import { ForkBadge } from "./forkSettings";
import { SettingError } from "./settingRows";

/** The name a project's organization takes on Home; an empty one gives back its owner's. */
export function ProjectOrganizationRow({ organization }: { organization: ProjectOrganization }) {
  const { id, name } = organization;
  const [draft, setDraft] = useState(name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setDraft(name), [name]);
  const next = draft.trim();
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const saved = await window.infinitary.projects.nameOrganization(id, next || null);
      setDraft(saved.name);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSaving(false);
    }
  };
  return (
    <form
      data-project-organization-row=""
      style={{ borderTop: "1px solid var(--line-1)" }}
      onSubmit={(event) => {
        event.preventDefault();
        if (next !== name && !saving) void save();
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
          padding: "10px 0",
        }}
      >
        <div style={{ minWidth: 220, flex: "1 1 0" }}>
          <div style={{ fontSize: "var(--text-sm)", fontWeight: 500, color: "var(--fg-1)" }}>
            {m.settingsProjectsOrganization()}
            <ForkBadge />
          </div>
          <div style={{ fontSize: "var(--text-xs)", color: "var(--fg-3)" }}>
            {m.settingsProjectsOrganizationDescription({ owner: id.slice(id.indexOf("/") + 1) })}
          </div>
        </div>
        <span style={{ display: "flex", gap: "var(--space-2)" }}>
          <Input
            aria-label={m.settingsProjectsOrganizationLabel()}
            maxLength={ORGANIZATION_NAME_MAX}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            disabled={next === name || saving}
            pending={saving}
          >
            {m.settingsProjectsFolderSave()}
          </Button>
        </span>
      </div>
      <SettingError error={error} surface="project-organization" />
    </form>
  );
}
