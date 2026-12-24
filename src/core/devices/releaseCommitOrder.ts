import { holds } from "../workspace/projectTags";

type Order = "older" | "newer" | null;

/**
 * Orders two release commits in the checkout this Mac's fork build was made
 * from (FORK.md, "Work computers follow the home's commit"), for
 * `compareBuilds`, which every reader of a computer's version calls at once:
 * so a pair is answered from what was read, and a pair not read yet answers
 * no order and starts one read, after which `changed` has every reader look
 * again. A commit is older only when git says it is an ancestor of the
 * other; a commit the checkout does not hold, or a read that failed, has no
 * order for this run, so nothing is updated by itself toward it.
 */
export class ReleaseCommitOrder {
  private readonly read = new Map<string, Order>();
  private readonly reading = new Set<string>();

  constructor(
    private readonly options: {
      /** The checkout `fork-build.json` names. */
      repo: string;
      /** A pair's order was read: the list and the update by itself look again. */
      changed: () => void;
    },
  ) {}

  /** `other` against `home`: older, newer, or undefined while unread or unordered. */
  order = (other: string, home: string): "older" | "newer" | undefined => {
    const key = `${other}>${home}`;
    const known = this.read.get(key);
    if (known !== undefined) return known ?? undefined;
    if (!this.reading.has(key)) {
      this.reading.add(key);
      void this.readOrder(key, other, home);
    }
    return undefined;
  };

  private async readOrder(key: string, other: string, home: string): Promise<void> {
    const { repo } = this.options;
    let order: Order = null;
    try {
      if (await holds(repo, other, home)) order = "older";
      else if (await holds(repo, home, other)) order = "newer";
    } catch (caught) {
      console.warn("[devices] could not order two release commits:", caught);
    }
    this.read.set(key, order);
    this.reading.delete(key);
    this.options.changed();
  }
}
