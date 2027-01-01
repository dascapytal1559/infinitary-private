import {
  type NotificationsSetting,
  type NotifyCards,
  notifyCardsSchema,
} from "@shared/notificationsSetting";
import { type ProjectGroupRecord, projectGroupRecordsSchema } from "@shared/projectGroups";
import { z } from "zod";

/** The `phone-push-key` row: the Apple push key's Secrets reference, never the key. */
const savedPhonePushKeySchema = z.looseObject({ ref: z.string().min(1) });

/**
 * The settings rows only this fork keeps (FORK.md), apart from upstream's in `SettingsStore`, which
 * extends this class and stays the one writer of the table.
 */
export abstract class ForkSettingsRows {
  protected abstract has(key: string): boolean;
  protected abstract get(key: string): unknown;
  protected abstract set(key: string, value: unknown): void;
  protected abstract remove(key: string): void;
  abstract getNotificationsEnabled(): boolean;

  /** The Secrets reference of the Apple push key kept for direct phone pushes, when one is named. */
  getPhonePushKey(): string | undefined {
    const parsed = savedPhonePushKeySchema.safeParse(this.get("phone-push-key"));
    return parsed.success ? parsed.data.ref : undefined;
  }

  /** Every reference the row names, or undefined when it cannot be read, so Secrets forgets no key it may name. */
  readPhonePushKeys(): string[] | undefined {
    if (!this.has("phone-push-key")) return [];
    const parsed = savedPhonePushKeySchema.safeParse(this.get("phone-push-key"));
    return parsed.success ? [parsed.data.ref] : undefined;
  }

  setPhonePushKey(ref: string | undefined): void {
    if (ref) this.set("phone-push-key", { ref });
    else this.remove("phone-push-key");
  }

  /**
   * The fork features an earlier build starred, from the `fork-feature-stars`
   * row it kept beside the look, which goes as they are read: the panel store
   * keeps them now (`forkStarHandlers`).
   */
  takeForkFeatureStars(): string[] {
    const stars = z.array(z.string()).safeParse(this.get("fork-feature-stars"));
    this.remove("fork-feature-stars");
    return stars.success ? stars.data : [];
  }

  /** Where each project an organization brought in stands (`ProjectGroups` is their one writer); undefined before any were kept. */
  getProjectGroups(): ProjectGroupRecord[] | undefined {
    const saved = this.get("project-groups");
    if (saved === undefined || saved === null) return undefined;
    const parsed = projectGroupRecordsSchema.safeParse(saved);
    return parsed.success ? parsed.data : [];
  }

  setProjectGroups(records: ProjectGroupRecord[]): void {
    this.set("project-groups", projectGroupRecordsSchema.parse(records));
  }

  /**
   * On or off, and which cards notify while on: Disaster and Urgent cards unless
   * the person chose every card. Two keys, so a switch turned off before the
   * choice existed stays off.
   */
  getNotifications(): NotificationsSetting {
    const cards = notifyCardsSchema.safeParse(this.get("notification-cards"));
    return {
      enabled: this.getNotificationsEnabled(),
      cards: cards.success ? cards.data : "priority",
    };
  }

  setNotifications(enabled: boolean, cards?: NotifyCards): void {
    this.set("notifications", enabled);
    if (cards) this.set("notification-cards", cards);
  }

  /**
   * Whether the advocate's guesses are on (docs/card-authoring.md, "The advocate's mark"). The
   * program that guesses reads this row itself, so its name and `true` are fixed for it too.
   */
  getAdvocateGuess(): boolean {
    return this.get("advocate-guess") === true;
  }

  setAdvocateGuess(on: boolean): void {
    if (on) this.set("advocate-guess", true);
    else this.remove("advocate-guess");
  }

  /** Whether each call's sound is kept (docs/live-voice/kept-sound.md): off until switched on, and off when the row cannot be read. */
  keepsCallSound(): boolean {
    return this.get("live-voice-sound") === true;
  }

  setKeepsCallSound(on: boolean): void {
    this.set("live-voice-sound", on);
  }
}
