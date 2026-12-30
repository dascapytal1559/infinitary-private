import * as m from "@shared/i18n/messages.generated";
import { useState } from "react";
import { setAdvocateGuess, useAdvocateGuess } from "../cards/advocateGuessView";
import { Switch } from "../design";
import { SettingRow } from "./settingRows";

/**
 * Settings → Appearance → Advocate's guess (docs/card-authoring.md, "The advocate's mark"): one
 * switch for every window and phone, kept on the first mate's computer.
 */
export function AdvocateGuessRow() {
  const view = useAdvocateGuess();
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  return (
    <SettingRow
      id="advocate-guess"
      error={failed ? m.settingsSaveFailed() : null}
      title={m.settingsAppearanceAdvocateGuess()}
      description={m.settingsAppearanceAdvocateGuessDescription()}
      control={
        <Switch
          checked={view?.on ?? false}
          // Unread, or a first mate's computer older than the switch.
          disabled={view === null}
          // Off rather than disabled, which would take the keyboard's focus from the switch it just pressed.
          off={saving}
          aria-label={m.settingsAppearanceAdvocateGuess()}
          onChange={(on) => {
            setFailed(false);
            setSaving(true);
            void setAdvocateGuess(on)
              .catch(() => setFailed(true))
              .finally(() => setSaving(false));
          }}
        />
      }
    />
  );
}
