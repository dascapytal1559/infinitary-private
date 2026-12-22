import { type SettingsShow, settingsShowSchema } from "@shared/showActions";
import { settingsShown } from "./stack";
import type { ShellState } from "./store";

/**
 * What Settings has in front of the message box (docs/composer.md, "What is
 * on screen"): its page, and the one item open on it, so a message can say
 * "this rule" and be understood. The titles stay in this window, for the
 * label in the box; a message carries the page and the item's id alone.
 */

/**
 * The sections whose open item a message names. Secrets and Integrations are
 * left out for good: which secret or connection is open never leaves the
 * window, so a message sent over them names the page alone.
 */
export type SectionWithItems =
  | "knowledge"
  | "automation"
  | "projects"
  | "devices"
  | "jobs-and-programs"
  | "fork"
  | "runbooks";

/** The item open on a page, by the name `show-settings` opens it with, and what the page calls it. */
export type OpenItem = { id: string; title: string };

export type OnScreen = {
  /** The Settings page drawn in the card, while it is drawn. */
  page: { section: string; name: string } | null;
  item: (OpenItem & { section: SectionWithItems }) | null;
  /** The place whose label was taken off this message (`placeKey`). */
  removed: string | null;
};

export const NOTHING_ON_SCREEN: OnScreen = { page: null, item: null, removed: null };

const itemOf = ({ page, item }: OnScreen) => (page && item?.section === page.section ? item : null);

const placeKey = (on: OnScreen): string | null =>
  on.page ? JSON.stringify([on.page.section, itemOf(on)?.id ?? null]) : null;

/** A removed label stays off until another page or item is in front, then the next one shows. */
export function withPlace(now: OnScreen, change: Pick<OnScreen, "page"> | Pick<OnScreen, "item">) {
  const next = { ...now, ...change };
  const key = placeKey(next);
  return key === null || key === next.removed ? next : { ...next, removed: null };
}

/** The place in front with its label taken off this message. */
export const withLabelRemoved = (now: OnScreen): OnScreen => ({ ...now, removed: placeKey(now) });

/** What the box's label names now: null with Settings not in front, or its label removed. */
export function labelledPlace(s: ShellState): { page: string; title: string | null } | null {
  const { page, removed } = s.onScreen;
  if (!page || !settingsShown(s) || placeKey(s.onScreen) === removed) return null;
  return { page: page.name, title: itemOf(s.onScreen)?.title ?? null };
}

/** What a message sent now carries of it. */
export function sentPlace(s: ShellState): SettingsShow | undefined {
  if (!labelledPlace(s) || !s.onScreen.page) return undefined;
  const { section } = s.onScreen.page;
  const item = itemOf(s.onScreen)?.id;
  // An id past what the message takes would have the whole message refused.
  return settingsShowSchema.safeParse({ section, item }).data ?? { section };
}
