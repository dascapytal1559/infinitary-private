import { formatNumber } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { DEFAULT_PANEL_SPACING, PANEL_SPACING_MOST } from "@shared/preferences";
import { useShellStore } from "../app/store";
import { SettingRow } from "./settingRows";

/**
 * Settings → Appearance → Panel spacing (docs/renderer.md, "Panel spacing"):
 * the space between one rail panel and the next, drawn as it moves.
 */
export function PanelSpacingRow({ error }: { error: string | null }) {
  const panelSpacing = useShellStore((s) => s.panelSpacing);
  const setPanelSpacing = useShellStore((s) => s.setPanelSpacing);
  const value = m.settingsAppearancePanelSpacingValue({ pixels: formatNumber(panelSpacing) });
  return (
    <SettingRow
      id="panel-spacing"
      error={error}
      title={m.settingsAppearancePanelSpacing()}
      description={m.settingsAppearancePanelSpacingDescription({
        pixels: formatNumber(DEFAULT_PANEL_SPACING),
      })}
      control={
        <label
          style={{
            display: "flex",
            alignItems: "center",
            gap: "var(--space-2)",
            color: "var(--fg-2)",
            fontFamily: "var(--font-ui)",
            fontSize: "var(--text-sm)",
          }}
        >
          <input
            type="range"
            min={0}
            max={PANEL_SPACING_MOST}
            step={1}
            value={panelSpacing}
            aria-label={m.settingsAppearancePanelSpacing()}
            aria-valuetext={value}
            onChange={(event) => setPanelSpacing(Number(event.target.value))}
            style={{ accentColor: "var(--accent)" }}
          />
          <span style={{ minWidth: "5ch", textAlign: "end", fontFamily: "var(--font-mono)" }}>
            {value}
          </span>
        </label>
      }
    />
  );
}
