import { SECRETS_PASSWORD_WORDS } from "@shared/secrets";
import { describe, expect, it } from "vitest";
import { disposableCustody } from "../../../tests/helpers/disposableCustody";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { asAView } from "../askedFromAView";
import { ProtectedSecrets } from "./protected";
import { SecretsSettings } from "./settings";

// Intent: INF-605 - Kun's design pass on the fork's Touch ID rule: "Replace
// the sensor test with a per-computer choice in Settings → Secrets, 'Never
// accept this computer's password'". The captain's reading of it: a Mac
// nobody sits at forwards its approvals to the laptop, so the switch narrows
// what approves a use and may be turned on from any window, while turning it
// off asks Touch ID at that Mac, which the password it refuses cannot give.
// The Mac's Touch ID and saved answer are stand-ins; custody is disposable.

const STUDIO = "studio-mac-mini";

function fixture({ on = true } = {}) {
  const switched = { on };
  const asked: string[] = [];
  let touchId = true;
  const settings = new SecretsSettings({
    open: (initialize) =>
      ProtectedSecrets.open({
        dir: scratchDir("secrets-never-password-"),
        custody: disposableCustody(),
        initialize,
        environment: () => ({}),
        authentication: {
          available: async () => true,
          confirm: async (reason) => {
            asked.push(reason);
            return touchId;
          },
          passwordSwitch: {
            on: () => switched.on,
            set: async (next) => {
              switched.on = next;
              return true;
            },
          },
        },
      }),
    homeName: () => "Studio Mac mini",
    raise: () => {},
    withdraw: () => {},
    changed: () => {},
  });
  return {
    settings,
    switched,
    asked,
    touchIdFails: () => {
      touchId = false;
    },
  };
}

describe("Never accept this Mac's password in Settings → Secrets", () => {
  it("turns on from a window on another computer without asking anyone", async () => {
    const f = fixture({ on: false });
    expect((await f.settings.view()).neverPassword).toBe(false);
    const view = await asAView(() => f.settings.action({ kind: "never-password", on: true }), {
      view: STUDIO,
    });
    expect(view.neverPassword).toBe(true);
    expect(view.message).toBe("Studio Mac mini no longer accepts its password for secret uses.");
    expect(f.asked).toEqual([]);
  });

  it("stays on when another computer's window turns it off, and names the Mac whose Touch ID can", async () => {
    const f = fixture();
    const view = await asAView(() => f.settings.action({ kind: "never-password", on: false }), {
      view: STUDIO,
    });
    expect(view.neverPassword).toBe(true);
    expect(view.message).toBe("Turning this off needs Touch ID at Studio Mac mini.");
    expect(f.asked).toEqual([]);
  });

  it("turns off in the Mac's own window only once Touch ID confirms it is you", async () => {
    const f = fixture();
    f.touchIdFails();
    const refused = await f.settings.action({ kind: "never-password", on: false });
    expect(refused.neverPassword).toBe(true);
    expect(refused.message).toBe(
      "Touch ID did not confirm it is you, so this Mac still never accepts its password.",
    );
    expect(f.asked).toEqual([SECRETS_PASSWORD_WORDS.reason]);

    const g = fixture();
    const saved = await g.settings.action({ kind: "never-password", on: false });
    expect(saved.neverPassword).toBe(false);
    expect(saved.message).toBe("This Mac accepts its password for secret uses again.");
  });
});
