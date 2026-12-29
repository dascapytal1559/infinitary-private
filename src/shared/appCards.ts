/**
 * What each card the app itself writes reads when it has a button
 * (`cardLabel` in cards.ts; docs/card-authoring.md, "What an app card reads").
 * "attention": work is stopped until the person acts. "decision": the app
 * asks for something while work goes on. One without a button is a note and
 * needs no row, whatever its id.
 *
 * Keys are the start of a card's id, and the longest that fits wins, so a
 * kind with ids of its own under another's (`card-auth-account-`) needs a row
 * only when it reads differently.
 */
const APP_CARD_LABELS: Readonly<Record<string, "attention" | "decision">> = {
  // The first mate's seat is paused, or its turn failed: nothing it was asked goes on.
  "card-fm-flagship-move": "attention",
  "card-fm-refused": "attention",
  "card-fm-no-headroom": "attention",
  "card-fm-turn-failure": "attention",
  "card-fm-auth": "attention",
  // Its model reads no pictures, so the message that carried them waits.
  "card-fm-pictures-unread": "attention",
  // A message got no answer, and nothing takes it up again unless it is asked again.
  "card-ask-": "attention",
  // A sign-in: an account's, a task's, a project host's, or every one after a move to a new computer.
  "card-auth-": "attention",
  "card-forge-": "attention",
  "card-sign-in-again-": "attention",
  // The provider no longer runs anything, so its sign-in is as good as gone.
  "card-coming-soon-": "attention",
  // No allowance left, or a spending limit reached.
  "card-claude-switch-": "attention",
  "card-credits-offer-": "attention",
  "card-spent-start-": "attention",
  "card-cost-": "attention",
  // A provider refused the account, so crew work on it waits.
  "card-crew-refused-": "attention",
  // A task that stands still until it is started, moved on or dropped.
  "card-stall-": "attention",
  "card-next-move-": "attention",
  "card-last-part-": "attention",
  // A task's own call waits for an answer: a secret, or a write through an integration.
  "card-secrets-use-": "attention",
  "card-secrets-ask-": "attention",
  "card-secrets-bring-": "attention",
  "write-ask-": "attention",
  "integration-ask-": "attention",

  // The first mate already works on another model.
  "card-fm-move-back": "decision",
  "card-fm-quiet": "decision",
  "card-fm-crew-only": "decision",
  // The account works on the login its command line holds.
  "card-claude-own-folder-": "decision",
  "card-antigravity-own-folder-": "decision",
  "card-antigravity-agy-sign-in": "decision",
  // Changes the first mate asks for in Settings, projects, computers, plugins and runbooks.
  "app-device-ability-": "decision",
  "app-device-scheduler-": "decision",
  "app-standby-keep-": "decision",
  "app-kept-job-forget-": "decision",
  "card-project-change-": "decision",
  "card-project-setup-": "decision",
  "card-project-contribution-": "decision",
  "card-project-group-": "decision",
  "card-device-setup-": "decision",
  "card-device-update-": "decision",
  "card-app-update-": "decision",
  "card-plugin-": "decision",
  // Offers, and answers gathered on one card, which nothing waits for.
  "card-secrets-enroll-": "decision",
  "card-run-": "decision",
  "event-screen-offer": "decision",
  "card-old-command-name-": "decision",
  "file-events:": "decision",
  "file-events-off:": "decision",
};

const STARTS = Object.keys(APP_CARD_LABELS).sort((a, b) => b.length - a.length);

type RefusesAppCard = ((id: string) => boolean) | undefined;

let refused: RefusesAppCard;

/**
 * Which app cards are refused when nobody gave their kind a row
 * (`checkAppCard`). Tests refuse every kind the app could raise
 * (tests/helpers/appCardsChoose.ts); the app itself sets none, since such a
 * card must still go up there. Answers the rule it replaces, to put back.
 */
export function refuseUnlabelledAppCards(refuses: RefusesAppCard): RefusesAppCard {
  const before = refused;
  refused = refuses;
  return before;
}

function rowOf(id: string): string | undefined {
  return STARTS.find((start) => id.startsWith(start));
}

/** Whether work is stopped until the person answers this app card; false for a card with no row. */
export function appCardStopsWork(id: string): boolean {
  const row = rowOf(id);
  return row !== undefined && APP_CARD_LABELS[row] === "attention";
}

/** Refuses an app card with a button whose kind has not chosen its label, where one is refused. */
export function checkAppCard(id: string): void {
  if (rowOf(id) === undefined && refused?.(id))
    throw new Error(
      `The app card "${id}" has a button and no row in APP_CARD_LABELS (src/shared/appCards.ts). Give its kind one: "attention" when work is stopped until the person acts, "decision" when it only asks. An id only a test uses goes in tests/helpers/appCardsChoose.ts.`,
    );
}
