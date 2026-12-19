/**
 * The app starts agy runs one at a time on a computer. agy saves a renewed
 * sign-in to the Mac's login keychain with `security add-generic-password
 * -U`; two saves at once fail one with exit status 45, and that run then
 * deletes the keychain item (agy #1959 and #2380, infinitary-labs #1789).
 * Every run renews when it starts after the one-hour token lapsed, so the
 * app's runs started together, such as an allowance read beside an offer
 * check, saved together. A short run holds its turn until it ends, a
 * crewmate's program until its conversation opens; a crewmate's program
 * renews later on its own clock, which nothing here orders.
 */
let last: Promise<unknown> = Promise.resolve();

/** Runs `run` once every agy run started before it has had its turn. */
export function oneAgyRunAtATime<T>(run: () => Promise<T>): Promise<T> {
  const turn = last.then(
    () => run(),
    () => run(),
  );
  last = turn.catch(() => undefined);
  return turn;
}
