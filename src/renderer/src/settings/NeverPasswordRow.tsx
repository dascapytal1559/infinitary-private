import { SECRETS_PASSWORD_WORDS, type SecretAction } from "@shared/secrets";
import { Switch } from "../design";
import { SettingRow } from "./settingRows";

/**
 * Never accept this Mac's password (docs/secrets.md, "Never accept this Mac's
 * password"). On turns from any window, since it only narrows what approves a
 * use; Off asks Touch ID at the first mate's Mac, so its note says so wherever
 * this window cannot give that.
 */
export function NeverPasswordRow({
  on,
  there,
  busy,
  act,
}: {
  on: boolean;
  /** The first mate's Mac's name in a window on another computer; null in its own window. */
  there: string | null;
  busy: boolean;
  act: (action: SecretAction) => Promise<void>;
}) {
  const words = SECRETS_PASSWORD_WORDS;
  return (
    <SettingRow
      id="never-password"
      title={words.title}
      description={words.description(on)}
      control={
        <Switch
          checked={on}
          aria-label={words.title}
          disabled={busy}
          off={on && there !== null}
          note={on ? words.offNote(there) : undefined}
          onChange={(next) => void act({ kind: "never-password", on: next })}
        />
      }
    />
  );
}
