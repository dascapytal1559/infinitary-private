import * as m from "@shared/i18n/messages.generated";
import { useEffect } from "react";
import { Switch } from "../design";
import { ROW_GAP, SettingRow } from "./settingRows";
import { useSettingSave } from "./useSettingSave";

/**
 * Settings → Intelligence → Live voice → Keep the sound of calls
 * (docs/live-voice/kept-sound.md). A first mate's computer from before the
 * setting keeps no sound and answers no read, so no row shows for it.
 */
export function CallSoundRow() {
  const { value, error, refresh, save } = useSettingSave(() =>
    window.infinitary.models.liveVoiceSound(),
  );
  useEffect(() => void refresh(), [refresh]);
  if (value === null) return null;

  const turn = (on: boolean) =>
    void save(
      () =>
        window.infinitary.models.setLiveVoiceSound(on).catch(() => {
          throw new Error(m.settingsSaveFailed());
        }),
      () => ({ on }),
    );
  return (
    <div style={{ marginTop: ROW_GAP }}>
      <SettingRow
        id="live-voice-sound"
        title={m.settingsLiveVoiceSound()}
        description={m.settingsLiveVoiceSoundNote()}
        error={error}
        control={
          <Switch checked={value.on} aria-label={m.settingsLiveVoiceSound()} onChange={turn} />
        }
      />
    </div>
  );
}
