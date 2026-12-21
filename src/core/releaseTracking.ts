import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReleaseIdentity, ReleaseTrackingRecord } from "@shared/releaseTracking";
import { compareSemver, parseSemver } from "../shared/semver.ts";

/**
 * Durable version tracking (docs/release-notes.md "Version tracking"): the
 * app records which logical version last ran, so a later build can say what is
 * new since. This keeps the record and shows nothing; the startup note
 * (`releaseNotes/startup.ts`) uses it for every launch that writes no note.
 *
 * The baseline is the previous successfully reconciled launch. An installed
 * version that never opened is not recoverable from today's installer, and an
 * unreadable version is never recorded: nothing here invents a previous
 * version.
 */

export type TrackingStore = {
  getReleaseTracking(): ReleaseTrackingRecord;
  setReleaseTracking(record: ReleaseTrackingRecord): void;
};

export type LaunchOutcome =
  /** First known baseline; recorded silently. */
  | "seeded"
  /** Same logical version as the baseline: a restart, a reinstall or a channel switch. */
  | "unchanged"
  | "upgraded"
  /** A compatible downgrade: the lower version becomes the baseline. */
  | "downgraded"
  /** The running version is not a SemVer, so nothing was recorded. */
  | "unreadable";

/** The release the catalog in `resourcesDir` is for, or nothing when it names none. */
function bundledRelease(resourcesDir: string): { version?: unknown; sourceCommit?: unknown } {
  try {
    const catalog = JSON.parse(readFileSync(join(resourcesDir, "release-notes.json"), "utf8")) as {
      release?: { version?: unknown; sourceCommit?: unknown };
    };
    return catalog.release ?? {};
  } catch {
    return {};
  }
}

/** The source commit a packaged build was made from, or null when it carries none. */
export function bundledSource(resourcesDir: string, version: string): string | null {
  const release = bundledRelease(resourcesDir);
  return release.version === version && typeof release.sourceCommit === "string"
    ? release.sourceCommit
    : null;
}

/**
 * The version this build's release note goes by. Every fork build of one
 * upstream release reports the same `version`, so its catalog adds the commit
 * as build metadata (`0.8.19+beb161e`), which tells two builds apart and ranks
 * them equal. The build's change log names the installed app by this too
 * (`fork/change-log.ts`), so its range starts at the version that app recorded.
 */
export function noteVersion(resourcesDir: string, version: string): string {
  const named = bundledRelease(resourcesDir).version;
  return typeof named === "string" && named.startsWith(`${version}+`) && parseSemver(named)
    ? named
    : version;
}

/**
 * Records this launch. The previous identity is read before the new one is
 * written and returned through `previous`, so the step that later builds the
 * upgrade note reads the true boundary.
 */
export function recordLaunch(
  store: TrackingStore,
  running: { version: string; source: string | null },
  now: () => number,
): { outcome: LaunchOutcome; previous: ReleaseIdentity | null } {
  if (!parseSemver(running.version)) return { outcome: "unreadable", previous: null };
  const record = store.getReleaseTracking();
  const baseline = record.baseline;
  const identity: ReleaseIdentity = {
    version: running.version,
    source: running.source,
    recordedAt: now(),
  };
  if (baseline && parseSemver(baseline.version) && baseline.version === running.version)
    return { outcome: "unchanged", previous: baseline };
  const known = baseline && parseSemver(baseline.version) ? baseline : null;
  store.setReleaseTracking({ ...record, baseline: identity, previous: known });
  if (!known) return { outcome: "seeded", previous: null };
  return {
    outcome: (compareSemver(running.version, known.version) ?? 0) > 0 ? "upgraded" : "downgraded",
    previous: known,
  };
}
