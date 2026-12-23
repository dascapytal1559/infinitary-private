/**
 * How long a copy following the stream live may lack a change after it was
 * saved and still read in sync. Each save leaves every copy behind until its
 * answer comes back, a round trip later; on a busy home that is several
 * times a second, and the line read catching up for a few tens of
 * milliseconds at each one (docs/devices.md, "Where each copy stands").
 */
export const LIVE_LAG_MS = 2_000;

/**
 * When a live copy's lag stops reading as in sync, while it still does: two
 * seconds after the oldest change it lacks was saved. `entries` are the
 * stream's kept changes in order.
 */
export function liveLagEnds(
  copy: { live: boolean; ack: number | null },
  entries: readonly { seq: number; at: number }[],
  now: number,
): number | null {
  const ack = copy.ack;
  if (!copy.live || ack === null) return null;
  const oldest = entries.find((entry) => entry.seq > ack);
  if (!oldest) return null;
  const ends = oldest.at + LIVE_LAG_MS;
  return ends > now ? ends : null;
}
