import * as m from "@shared/i18n/messages.generated";
import { PROJECT_ICON_TYPES } from "@shared/projectIcon";
import { useRef, useState } from "react";
import { ProjectIcon } from "../app/ProjectIcon";
import { Button } from "../design";
import { ForkBadge } from "./forkSettings";
import { SettingError } from "./settingRows";

/** A chosen file's bytes in base64, as the set-icon channel takes them. */
function base64Of(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result);
      resolve(url.slice(url.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/**
 * A project's icon on its page, or a project group's on its own: Change picks
 * a picture, Remove clears it, and both save at once.
 */
export function ProjectIconRow({
  iconKey,
  name,
  letters,
  hash,
  description = m.settingsProjectsIconDescription(),
}: {
  /** The project's id, or `groupIconKey` of the group's. */
  iconKey: string;
  name: string;
  letters?: string;
  hash: string | undefined;
  description?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (file: File | null) => {
    setSaving(true);
    setError(null);
    try {
      await window.infinitary.projects.setIcon(iconKey, file ? await base64Of(file) : null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSaving(false);
    }
  };
  return (
    <div data-project-icon-row="" style={{ borderTop: "1px solid var(--line-1)" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
          padding: "10px 0",
        }}
      >
        <ProjectIcon name={name} letters={letters} hash={hash} size={30} />
        <div style={{ minWidth: 0, flex: "1 1 0" }}>
          <div style={{ fontSize: "var(--text-sm)", fontWeight: 500, color: "var(--fg-1)" }}>
            {m.settingsProjectsIcon()}
            <ForkBadge />
          </div>
          <div style={{ fontSize: "var(--text-xs)", color: "var(--fg-3)" }}>{description}</div>
        </div>
        <span style={{ display: "flex", gap: "var(--space-2)" }}>
          <Button
            size="sm"
            variant="secondary"
            disabled={saving}
            onClick={() => input.current?.click()}
          >
            {m.settingsProjectsIconChange()}
          </Button>
          {hash && (
            <Button size="sm" variant="ghost" disabled={saving} onClick={() => void save(null)}>
              {m.settingsProjectsIconRemove()}
            </Button>
          )}
        </span>
        <input
          ref={input}
          type="file"
          hidden
          accept={PROJECT_ICON_TYPES.join(",")}
          onChange={(event) => {
            const file = event.target.files?.[0];
            // Cleared so picking the same file again is heard again.
            event.target.value = "";
            if (file) void save(file);
          }}
        />
      </div>
      <SettingError error={error} surface="project-icon" />
    </div>
  );
}
