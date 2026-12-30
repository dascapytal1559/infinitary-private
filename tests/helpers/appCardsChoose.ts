import { refuseUnlevelledAppCards } from "../../src/shared/appCards";

/**
 * Starts of the ids upstream's tests give a card they raise as the app's own,
 * none of which the app uses, so no sync edits those tests. A card the app
 * does raise takes a row in `APP_CARD_LEVELS` instead of a line here.
 */
const MADE_UP = [
  "allow-",
  "auth-any",
  "auth-restore",
  "c-",
  "card-app-asker",
  "card-app-firstmate",
  "card-app-nobody",
  "card-chart",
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
  "task-sign-in",
];

// Upstream numbers these cards after its made-up tasks ("card-t4", "t8-3"). The
// digit keeps a kind that only starts with the letter, such as "card-task-",
// refused.
const MADE_UP_NUMBERED = /^(?:card-)?t\d/;

// Every app card a test raises with a button needs a High or Normal row in
// `APP_CARD_LEVELS` (src/shared/appCards.ts): a new kind, or one an upstream
// sync brings, fails the tests that raise it until someone adds one.
refuseUnlevelledAppCards(
  (id) => !MADE_UP.some((start) => id.startsWith(start)) && !MADE_UP_NUMBERED.test(id),
);
