import type { FreshAuthentication, PasswordSwitch } from "./approvals";

/**
 * What a Mac's own confirmation lacks or refuses: no Touch ID sensor, and
 * the Never accept this Mac's password switch (docs/secrets.md, "On a
 * computer that cannot confirm you"). It sits apart from `ProtectedSecrets`
 * to keep protected.ts, upstream's file, under the size check's warning line
 * (scripts/file-sizes.ts).
 */
export class MacConfirmation {
  constructor(private readonly authentication: () => FreshAuthentication | undefined) {}

  /** Whether it cannot because this Mac has no Touch ID sensor (`FreshAuthentication.lacksSensor`). */
  async lacksSensor(): Promise<boolean> {
    try {
      return (await this.authentication()?.lacksSensor?.()) === true;
    } catch {
      return false;
    }
  }

  /** This Mac's Never accept its password switch (`FreshAuthentication.passwordSwitch`); none elsewhere. */
  passwordSwitch(): PasswordSwitch | undefined {
    return this.authentication()?.passwordSwitch;
  }

  /**
   * Turns Never accept this Mac's password on, or off once the person
   * confirms here now. Turning it off asks under the switch, so Touch ID
   * alone: the password it refuses never turns it off.
   */
  async setPasswordSwitch(
    on: boolean,
    reason: string,
  ): Promise<"saved" | "refused" | "unavailable"> {
    const choice = this.passwordSwitch();
    if (!choice) return "unavailable";
    if (!on) {
      let confirmed = false;
      try {
        confirmed = (await this.authentication()?.confirm(reason)) === true;
      } catch {
        /* No fresh confirmation leaves the switch on. */
      }
      if (!confirmed) return "refused";
    }
    return (await choice.set(on).catch(() => false)) ? "saved" : "unavailable";
  }
}
