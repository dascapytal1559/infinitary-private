import { ownComputerNamesSchema } from "@shared/devices";

/**
 * The first mate's computer's name, read again on each change of its device
 * list, as its own row in Settings does: a rename there changes the list,
 * while its welcome says the new name only at the next connection
 * (docs/devices.md, "A name the person chooses"). A window on another
 * computer and a browser's window each keep one, and the name read stands
 * until the next welcome, which says the name as it then is.
 */
export class HomeRenamed {
  private renamed: string | null = null;
  /** The welcomes heard, so a name read before the newest one is dropped. */
  private welcomes = 0;
  /** A read is under way, and whether the list changed again meanwhile. */
  private reading: "idle" | "reading" | "again" = "idle";

  constructor(
    /** Asks the first mate's computer for its names (`inf:devices:own-name`). */
    private readonly readNames: () => Promise<unknown>,
    /** The name the window shows now. */
    private readonly shown: () => string,
    /** Tells the window of a new name. */
    private readonly changed: () => void,
  ) {}

  /** The name read after the list last changed, when it differs from the welcome's. */
  name(): string | null {
    return this.renamed;
  }

  welcomed(): void {
    this.welcomes += 1;
    this.renamed = null;
  }

  /** The list changed there: one read at a time, and one more for a change heard meanwhile. */
  listChanged(): void {
    if (this.reading !== "idle") {
      this.reading = "again";
      return;
    }
    this.reading = "reading";
    const welcome = this.welcomes;
    Promise.resolve()
      .then(this.readNames)
      .then((answer) => {
        const names = ownComputerNamesSchema.safeParse(answer);
        if (!names.success || welcome !== this.welcomes) return;
        const name = names.data.chosen ?? names.data.name;
        if (name === this.shown()) return;
        this.renamed = name;
        this.changed();
      })
      .catch(() => {
        // Out of reach, or a home too old to answer: its next welcome says its name.
      })
      .finally(() => {
        const again = this.reading === "again";
        this.reading = "idle";
        if (again) this.listChanged();
      });
  }
}
