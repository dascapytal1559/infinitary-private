import * as m from "@shared/i18n/messages.generated";
import type { PhonePushKeyView } from "@shared/phonePushKey";
import { useEffect, useState } from "react";
import { Button, Input } from "../design";
import { ConsentDialog } from "../design/core/ConsentDialog";
import { SettingRow } from "./settingRows";

/** Where Apple lists the keys its push service takes. */
const APPLE_KEYS_URL = "developer.apple.com/account/resources/authkeys";
const TEN_CHARACTERS = /^[A-Z0-9]{10}$/;

/**
 * The Apple push key behind direct phone pushes (docs/phone-push.md, "Direct
 * pushes"): write-only, so the fields start empty every time and nothing here
 * reads a kept key back.
 */
export function PhonePushKeyRow() {
  const [view, setView] = useState<PhonePushKeyView | null>(null);
  const [open, setOpen] = useState(false);
  const [p8, setP8] = useState("");
  const [keyId, setKeyId] = useState("");
  const [teamId, setTeamId] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void window.infinitary.devices
      .pushKey()
      .then((read) => live && setView(read))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  if (!view?.available) return null;

  const close = () => {
    setP8("");
    setKeyId("");
    setTeamId("");
    setOpen(false);
  };
  const save = () => {
    const id = keyId.trim().toUpperCase();
    const team = teamId.trim().toUpperCase();
    if (!p8.includes("PRIVATE KEY") || !TEN_CHARACTERS.test(id) || !TEN_CHARACTERS.test(team)) {
      setProblem(m.settingsPushKeyInvalid());
      return;
    }
    const sent = { p8, keyId: id, teamId: team };
    close();
    void window.infinitary.devices.setPushKey(sent).then(
      (next) => {
        setView(next);
        setProblem(next.refused ? m.settingsPushKeyInvalid() : null);
      },
      () => setProblem(m.settingsPushKeyNotKept()),
    );
  };

  return (
    <>
      <SettingRow
        id="phone-push-key"
        error={problem}
        title={m.settingsPushKeyHeading()}
        description={m.settingsPushKeyDescription()}
        detail={view.kept ? m.settingsPushKeyKept() : m.settingsPushKeyNone()}
        control={
          <span style={{ display: "flex", gap: "var(--space-2)" }}>
            <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
              {m.settingsPushKeySet()}
            </Button>
            {view.kept && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  void window.infinitary.devices.removePushKey().then(setView, () => {})
                }
              >
                {m.settingsPushKeyRemove()}
              </Button>
            )}
          </span>
        }
      />
      {open && (
        <ConsentDialog
          title={m.settingsPushKeyHeading()}
          facts={[[m.settingsPushKeyHeading(), m.settingsPushKeyNote()]]}
          act={m.settingsPushKeySave()}
          actDisabled={!p8.trim() || !keyId.trim() || !teamId.trim()}
          onClose={close}
          onAct={save}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-2)" }}>
            <Input
              // Write-only: the fields start empty every time, and no call here returns a kept key.
              type="password"
              mono
              autoComplete="off"
              aria-label={m.settingsPushKeyP8Label()}
              placeholder={m.settingsPushKeyP8Label()}
              value={p8}
              onChange={(event) => setP8(event.target.value)}
            />
            <Input
              mono
              autoComplete="off"
              aria-label={m.settingsPushKeyIdLabel()}
              placeholder={m.settingsPushKeyIdLabel()}
              value={keyId}
              onChange={(event) => setKeyId(event.target.value)}
            />
            <Input
              mono
              autoComplete="off"
              aria-label={m.settingsPushKeyTeamLabel()}
              placeholder={m.settingsPushKeyTeamLabel()}
              value={teamId}
              onChange={(event) => setTeamId(event.target.value)}
            />
            <span style={{ fontSize: "var(--text-xs)", color: "var(--fg-3)" }}>
              {APPLE_KEYS_URL}
            </span>
          </div>
        </ConsentDialog>
      )}
    </>
  );
}
