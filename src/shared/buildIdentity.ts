import { z } from "zod";
import { compareSemver } from "./semver";

/**
 * Which build of Infinitary a copy runs (docs/devices.md, "Matching the
 * home's build"): an installed release by its version and the commit its
 * source index names, or a run from source by its commit. A computer that
 * runs work says it in its hello (`build`, `source-builds`), and the home
 * compares it with its own (`compareBuilds`).
 */
export const buildIdentitySchema = z.object({
  /** The commit the build was made from: a release's source index's, or a source run's. */
  commit: z
    .string()
    .regex(/^[a-f0-9]{40,64}$/)
    .optional(),
  /** True for a run from source: absent for an installed release. */
  source: z.literal(true).optional(),
});
export type BuildIdentity = z.infer<typeof buildIdentitySchema>;

/** What one side said of itself: its contract, its version of Infinitary, and its build. */
export type BuildSide = {
  contract: string;
  app?: string | undefined;
  build?: BuildIdentity | undefined;
};

/**
 * How a computer's build stands against the home's, the one comparison
 * Settings -> Devices, the update by itself and the update card read:
 *
 * - `same`: nothing to match.
 * - otherwise the build Match brings it to (`target`): `release`, the home's
 *   installed version, delivered as today's update; or `source`, the home's
 *   commit, sent as an archive that computer builds. `than` orders two
 *   releases, or two contracts when no release can be ordered, which holds
 *   new work on a computer that is behind.
 */
export type BuildMatch =
  | { same: true }
  | {
      same: false;
      target: "release" | "source";
      than?: "older" | "newer";
      /**
       * Two releases of one version built from different commits, a build of
       * the fork and upstream's release or two builds of the fork (FORK.md,
       * "Work computers follow the home's commit"): each one's commit.
       */
      commits?: { home: string; other: string };
    };

/**
 * How one commit stands against another in the home's own history: `older`
 * when `other` is an ancestor of `home`, `newer` when `home` is an ancestor
 * of `other`, undefined when neither or not yet read.
 */
export type CommitOrder = (other: string, home: string) => "older" | "newer" | undefined;

/** Whether a build is a run from source that names the commit it runs. */
export function sourceCommitOf(build: BuildIdentity | undefined): string | null {
  return build?.source && build.commit ? build.commit : null;
}

const orderOf = (order: number | null): "older" | "newer" | undefined =>
  order ? (order < 0 ? "older" : "newer") : undefined;

/**
 * Compares a computer's build with the home's (`BuildMatch`). Two releases
 * compare by version as they always have. A home run from source names its
 * commit (`pnpm dev`'s starter), and is matched by commit, whatever the other
 * runs. A home on a release brings a computer that runs source back to that
 * release. A build of the fork names its release's commit too: two releases
 * of one version that each name a commit are the same only on one commit,
 * and are ordered only by `order`, since both carry the same version.
 */
export function compareBuilds(home: BuildSide, other: BuildSide, order?: CommitOrder): BuildMatch {
  const contracts = orderOf(compareSemver(other.contract, home.contract));
  const homeCommit = sourceCommitOf(home.build);
  if (homeCommit) {
    if (sourceCommitOf(other.build) === homeCommit) return { same: true };
    return { same: false, target: "source", ...(contracts ? { than: contracts } : {}) };
  }
  if (other.build?.source)
    return { same: false, target: "release", ...(contracts ? { than: contracts } : {}) };
  const apps = other.app !== undefined && home.app !== undefined;
  if (apps ? other.app === home.app : other.contract === home.contract) {
    const commits = apps ? releaseCommits(home.build, other.build) : null;
    if (!commits) return { same: true };
    const than = order?.(commits.other, commits.home);
    return { same: false, target: "release", ...(than ? { than } : {}), commits };
  }
  const than = apps ? orderOf(compareSemver(other.app as string, home.app as string)) : contracts;
  return { same: false, target: "release", ...(than ? { than } : {}) };
}

/** Each side's release commit, when both name one and they differ. */
function releaseCommits(
  home: BuildIdentity | undefined,
  other: BuildIdentity | undefined,
): { home: string; other: string } | null {
  if (!home?.commit || !other?.commit || home.source || other.source) return null;
  return home.commit === other.commit ? null : { home: home.commit, other: other.commit };
}

/**
 * A release named with its commit as the fork's What's new names a build
 * (FORK.md, "Going live"): `0.8.20+6e0d6d6`; the version alone without one.
 */
export function releaseName(app: string, commit?: string | null): string {
  return commit ? `${app}+${shortCommit(commit)}` : app;
}

/** A commit as Settings shows it: its first seven characters. */
export function shortCommit(commit: string): string {
  return commit.slice(0, 7);
}
