import { refuseUnlabelledAppCards } from "../../src/shared/appCards";

/**
 * Starts of the ids upstream's tests give a card they raise as the app's own,
 * none of which the app uses, so no sync edits those tests. A card the app
 * does raise takes a row in `APP_CARD_LABELS` instead of a line here.
 */
const MADE_UP = [
  "auth-restore",
  "c-",
  "card-app-asker",
  "card-app-firstmate",
  "card-app-nobody",
  "card-check-",
  "card-consent",
  "card-fseventsd-auto-off",
  "card-host-",
  "card-merge-triage",
  "card-phone-readiness",
  "card-secrets-high",
  "card-unnamed",
  "fm-pull-merge",
  "host",
];

// Every app card a test raises with a button must have chosen Attention or
// Decision (src/shared/appCards.ts): a new kind, or one an upstream sync
// brings, fails the tests that raise it until someone decides.
export const refusesAppCard = (id: string): boolean =>
  !MADE_UP.some((start) => id.startsWith(start));

refuseUnlabelledAppCards(refusesAppCard);
