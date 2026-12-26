import { refuseUnlabelledAppCards } from "../../src/shared/appCards";

// Every app card a test raises with a button must have chosen Attention or
// Decision (src/shared/appCards.ts): a new kind, or one an upstream sync
// brings, fails the tests that raise it until someone decides.
refuseUnlabelledAppCards(true);
