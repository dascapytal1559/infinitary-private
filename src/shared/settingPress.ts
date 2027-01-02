import { z } from "zod";

/**
 * The settings whose card changes them on the captain's press
 * (primitives/app-actions.md, "A card whose press changes the setting"):
 * the first mate asks for the card, the home writes it from its own facts,
 * and only the captain's press on it runs the change.
 */
export const SETTING_PRESS_ACTIONS = [
  "device-ability",
  "device-scheduler",
  "standby-keep",
  "kept-job-forget",
  "secret-forget",
  "home-restart",
] as const;
export type SettingPressAction = (typeof SETTING_PRESS_ACTIONS)[number];

export function isSettingPress(action: string): action is SettingPressAction {
  return (SETTING_PRESS_ACTIONS as readonly string[]).includes(action);
}

export const CHANGE_SETTING_OP = "change-setting" as const;

/** What the press button carries, as JSON in its host effect's `arg`. */
export const settingPressArgSchema = z.strictObject({
  /** The card it sits on, so the button is good on no other. */
  card: z.string().min(1).max(200),
  action: z.enum(SETTING_PRESS_ACTIONS),
  value: z.record(z.string(), z.unknown()),
  /** The digest of the facts the card says; a press whose facts differ changes nothing. */
  stands: z.string().min(1).max(64),
});
export type SettingPressArg = z.infer<typeof settingPressArgSchema>;

/**
 * Restart to latest as the home offers it, read as its card is written and
 * again at the press (FORK.md, "Updating itself"): the confirmation's id, the
 * commits it names and what it stops, or why the home offers none.
 */
export type HomeRestartToOffer =
  | {
      offer: string;
      target: string;
      running: string;
      built: boolean;
      tasks: number;
      jobs: number;
    }
  | { offer: null; problem: string };

/**
 * A saved secret as the card asking to forget it reads it: never its value. The
 * press carries this reading, since the store answers later than a card's other
 * facts, and the home reads it again where it forgets (`CardSecret`).
 */
export type SecretToForget =
  /** Secrets cannot be read now: it is locked, or needs recovery. */
  | { state: "closed" }
  /** Its record is there, or may be, and cannot be read. */
  | { state: "unread" }
  | { state: "gone" }
  /** Hidden from agents, so nothing that names it leaves the home. */
  | { state: "app-kept" }
  | {
      state: "here";
      name: string;
      version: number;
      revision: string;
      /** The connections and services holding a copy, which keep working. */
      holders: string[];
    };

/** The one saved record a card named, so another saved under the same reference since is never it. */
export type CardSecret = {
  version: number;
  revision: string;
  /** Throws unless the card says what this reading does; Secrets calls it with no other write in between. */
  stillStands: (now: SecretToForget) => void;
};
