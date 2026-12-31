/**
 * The level of each card the app itself writes when it has a button
 * (`cardLevelOf` in cardLevel.ts; docs/card-authoring.md, "An app card's
 * level"). "high": work is stopped until the person acts. "normal": the app
 * asks for something while work goes on, so only its task's own rank, or for a
 * run card a more pressing card it lists (stackRanks.ts), makes it High. No row
 * is urgent: the app never wakes anyone. One without a button is a note and
 * needs no row, whatever its id.
 *
 * Keys are the start of a card's id, and the longest that fits wins, so a
 * kind with ids of its own under another's (`card-auth-account-`) needs a row
 * only when it reads differently.
 */
export const APP_CARD_LEVELS: Readonly<Record<string, "high" | "normal">> = {
  // The first mate's seat is paused, or its turn failed: nothing it was asked goes on.
  "card-fm-flagship-move": "high",
  "card-fm-refused": "high",
  "card-fm-no-headroom": "high",
  "card-fm-turn-failure": "high",
  "card-fm-auth": "high",
  // Its model reads no pictures, so the message that carried them waits.
  "card-fm-pictures-unread": "high",
  // A message got no answer, and nothing takes it up again unless it is asked again.
  "card-ask-": "high",
  // A sign-in: an account's, a task's, a project host's, or every one after a move to a new computer.
  "card-auth-": "high",
  "card-forge-": "high",
  "card-sign-in-again-": "high",
  // The provider no longer runs anything, so its sign-in is as good as gone.
  "card-coming-soon-": "high",
  // No allowance left, or a spending limit reached.
  "card-claude-switch-": "high",
  "card-credits-offer-": "high",
  "card-spent-start-": "high",
  "card-cost-": "high",
  // A provider refused the account, so crew work on it waits.
  "card-crew-refused-": "high",
  // A task that stands still until it is started, moved on or dropped.
  "card-stall-": "high",
  "card-next-move-": "high",
  "card-last-part-": "high",
  "card-sandbox-": "high",
  // A project's tasks start nowhere until its code may go to the cloud account they name.
  "cloud-ask-": "high",
  // A task's own call waits for an answer: a secret, or a write through an integration.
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
export function appCardLevel(id: string): "high" | "normal" {
  const row = rowOf(id);
  return (row !== undefined && APP_CARD_LEVELS[row]) || "normal";
}

/** Refuses an app card with a button whose kind has not chosen its level, where one is refused. */
export function checkAppCard(id: string): void {
  if (rowOf(id) === undefined && refused?.(id))
    throw new Error(
      `The app card "${id}" has a button and no row in APP_CARD_LEVELS (src/shared/appCards.ts). Give its kind one: "high" when work is stopped until the person acts, "normal" when it only asks. An id only a test uses goes in tests/helpers/appCardsChoose.ts.`,
    );
}
