import * as m from "@shared/i18n/messages.generated";
import { useEffect, useState } from "react";
import { Switch } from "../design";
import { ROW_GAP, SettingRow } from "./settingRows";

/**
 * Settings → Intelligence → Live voice → Keep the sound of calls
 * (docs/live-voice/kept-sound.md). A first mate's computer from before the
 * setting keeps no sound and answers no read, so no row shows for it.
 */
export function CallSoundRow() {
  const [on, setOn] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    window.infinitary.models.liveVoiceSound().then(
      (kept) => live && setOn(kept.on),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  if (on === null) return null;

  const turn = (next: boolean) => {
    setSaving(true);
    setError(null);
    window.infinitary.models
      .setLiveVoiceSound(next)
      .then(
        (kept) => setOn(kept.on),
        () => setError(m.settingsSaveFailed()),
      )
      .finally(() => setSaving(false));
  };
  return (
    <div style={{ marginTop: ROW_GAP }}>
      <SettingRow
        id="live-voice-sound"
        title={m.settingsLiveVoiceSound()}
        description={m.settingsLiveVoiceSoundNote()}
        error={error}
        control={
          <Switch
            checked={on}
            aria-label={m.settingsLiveVoiceSound()}
            // Not disabled while the home answers: a disabled button drops the keyboard's focus.
            off={saving}
            onChange={turn}
          />
        }
      />
    </div>
  );
}
