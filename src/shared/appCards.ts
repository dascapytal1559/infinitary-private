/**
 * The level of each card the app itself writes when it has a button
 * (`cardLevelOf` in cardLevel.ts; docs/card-authoring.md, "An app card's
 * level"). "urgent": work is stopped until the person acts, so it notifies.
 * "high": a quick permission, which goes ahead of the person's other cards and
 * notifies nobody. "normal": the app asks for something while work goes on, so
 * only its task's own rank, or for a run card a more pressing card it lists
 * (stackRanks.ts), raises it. No row is a Disaster: the app never wakes anyone.
 * One without a button is a note and needs no row, whatever its id.
 *
 * Keys are the start of a card's id, and the longest that fits wins, so a
 * kind with ids of its own under another's (`card-auth-account-`) needs a row
 * only when it reads differently.
 */
export const APP_CARD_LEVELS: Readonly<Record<string, "urgent" | "high" | "normal">> = {
  // The first mate's seat is paused, or its turn failed: nothing it was asked goes on.
  "card-fm-flagship-move": "urgent",
  "card-fm-refused": "urgent",
  "card-fm-no-headroom": "urgent",
  "card-fm-turn-failure": "urgent",
  "card-fm-auth": "urgent",
  // Its model reads no pictures, so the message that carried them waits.
  "card-fm-pictures-unread": "urgent",
  // A message got no answer, and nothing takes it up again unless it is asked again.
  "card-ask-": "urgent",
  // A sign-in: an account's, a task's, a project host's, or every one after a move to a new computer.
  "card-auth-": "urgent",
  "card-forge-": "urgent",
  "card-sign-in-again-": "urgent",
  // The provider no longer runs anything, so its sign-in is as good as gone.
  "card-coming-soon-": "urgent",
  // No allowance left, or a spending limit reached.
  "card-claude-switch-": "urgent",
  "card-credits-offer-": "urgent",
  "card-spent-start-": "urgent",
  "card-cost-": "urgent",
  // A provider refused the account, so crew work on it waits.
  "card-crew-refused-": "urgent",
  // A task that stands still until it is started, moved on or dropped.
  "card-stall-": "urgent",
  "card-next-move-": "urgent",
  "card-last-part-": "urgent",
  "card-sandbox-": "urgent",
  // A project's tasks start nowhere until its code may go to the cloud account they name.
  "cloud-ask-": "urgent",
  // Permissions, each a quick yes or no: a secret, or a write through an integration.
  "card-secrets-use-": "high",
  "card-secrets-ask-": "high",
  "card-secrets-bring-": "high",
  "write-ask-": "high",
  "integration-ask-": "high",

  // The first mate already works on another model.
  "card-fm-move-back": "normal",
  "card-fm-quiet": "normal",
  "card-fm-crew-only": "normal",
  // The account works on the login its command line holds.
  "card-claude-own-folder-": "normal",
  "card-antigravity-own-folder-": "normal",
  "card-antigravity-agy-sign-in": "normal",
  // Changes the first mate asks for in Settings, projects, computers, plugins and runbooks.
  "app-device-ability-": "normal",
  "app-device-scheduler-": "normal",
  "app-standby-keep-": "normal",
  "app-kept-job-forget-": "normal",
  "app-secret-forget-": "normal",
  "app-home-restart": "normal",
  "card-project-change-": "normal",
  "card-project-setup-": "normal",
  "card-project-contribution-": "normal",
  "card-project-group-": "normal",
  "card-device-setup-": "normal",
  "card-device-update-": "normal",
  "card-app-update-": "normal",
  "card-plugin-": "normal",
  // Offers, and answers gathered on one card, which nothing waits for.
  "card-secrets-enroll-": "normal",
  "card-run-": "normal",
  "event-screen-offer": "normal",
  "card-old-command-name-": "normal",
  "file-events:": "normal",
  "file-events-off:": "normal",
};

const STARTS = Object.keys(APP_CARD_LEVELS).sort((a, b) => b.length - a.length);

type RefusesAppCard = ((id: string) => boolean) | undefined;

let refused: RefusesAppCard;

/**
 * Which app cards are refused when nobody gave their kind a row
 * (`checkAppCard`). Tests refuse every kind the app could raise
 * (tests/helpers/appCardsChoose.ts); the app itself sets none, since such a
 * card must still go up there. Answers the rule it replaces, to put back.
 */
export function refuseUnlevelledAppCards(refuses: RefusesAppCard): RefusesAppCard {
  const before = refused;
  refused = refuses;
  return before;
}

function rowOf(id: string): string | undefined {
  return STARTS.find((start) => id.startsWith(start));
}

/** The table's level for this app card; normal for a card with no row. */
export function appCardLevel(id: string): "urgent" | "high" | "normal" {
  const row = rowOf(id);
  return (row !== undefined && APP_CARD_LEVELS[row]) || "normal";
}

/** Refuses an app card with a button whose kind has not chosen its level, where one is refused. */
export function checkAppCard(id: string): void {
  if (rowOf(id) === undefined && refused?.(id))
    throw new Error(
      `The app card "${id}" has a button and no row in APP_CARD_LEVELS (src/shared/appCards.ts). Give its kind one: "urgent" when work is stopped until the person acts, which notifies them, "high" for a quick permission, which does not, "normal" when it only asks. An id only a test uses goes in tests/helpers/appCardsChoose.ts.`,
    );
}
