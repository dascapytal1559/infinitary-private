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
          aria-label={m.settingsAppearanceAdvocateGuess()}
          onChange={(on) => {
            setFailed(false);
            void setAdvocateGuess(on).catch(() => setFailed(true));
          }}
        />
      }
    />
  );
}
