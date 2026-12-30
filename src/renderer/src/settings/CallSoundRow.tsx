import * as m from "@shared/i18n/messages.generated";
import { isLostAnswer } from "@shared/lostAnswer";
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
  const { value, error, saving, refresh, save } = useSettingSave(() =>
    window.infinitary.models.liveVoiceSound(),
  );
  useEffect(() => void refresh(), [refresh]);
  if (value === null) return null;

  // Drawn at the press, Off would say no call is kept while one still is, so only the home's answer moves it.
  const turn = (on: boolean) =>
    void save(() =>
      window.infinitary.models.setLiveVoiceSound(on).catch((caught) => {
        throw new Error(
          isLostAnswer(caught, "inf:settings:live-voice:sound:set")
            ? m.phoneJoinUnconfirmed()
            : m.settingsSaveFailed(),
        );
      }),
    );
  return (
    <div style={{ marginTop: ROW_GAP }}>
      <SettingRow
        id="live-voice-sound"
        title={m.settingsLiveVoiceSound()}
        description={m.settingsLiveVoiceSoundNote()}
        error={error}
        control={
          <Switch
            checked={value.on}
            aria-label={m.settingsLiveVoiceSound()}
            pending={saving}
            onChange={turn}
          />
        }
      />
    </div>
  );
}
