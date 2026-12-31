import type { BuildChangesAsk } from "@shared/buildChanges";
import { type Card, FIRSTMATE_CARD_META } from "@shared/cards";
import {
  cardWordsMark,
  englishOf,
  type Said,
  type SaidPart,
  said,
  saidMark,
  saidPart,
} from "@shared/i18n/said";
import { hostCard } from "../orchestrator/hostCards";
import { areaGroups, escapeHtml } from "../releaseNotes/briefing";
import { createNotesReader, type NotesBetween, type NotesReader } from "../releaseNotes/gitNotes";
import { git } from "../workspace/git";

/**
 * The card a press of "+N" in the fork's update graph brings up (FORK.md,
 * "Updating itself"): what Build or Restart would bring, or what upstream has
 * that Build does not bring, in What's new's layout.
 *
 * One card id for a build and one for upstream, so a press never makes a
 * second card. What's new is told nothing: the build's own note still lists
 * everything after the restart (docs/release-notes.md, "The startup note").
 */
export const BUILD_CHANGES_CARD_ID = "card-build-changes";
export const UPSTREAM_CHANGES_CARD_ID = "card-upstream-changes";

const MAIN = "refs/heads/main";
/** How often an open upstream card is checked against a sync that brought its changes in. */
const EVERY_MS = 60_000;

type Stretch = BuildChangesAsk["stretch"];

const TITLE: Record<Stretch, Said> = {
  build: said("updateForkChangesBuild"),
  building: said("updateForkChangesBuilding"),
  restart: said("updateForkChangesRestart"),
  adds: said("updateForkChangesAdds"),
  upstream: said("updateForkListUpstream"),
};

const RUNNING = said("updateForkTrackRunning");
const BUILT = said("updateForkTrackBuilt");
const LOCAL_MAIN = said("updateForkTrackMain");
const UPSTREAM = said("updateForkTrackUpstream");

/** The graph's own names of the two commits a stretch runs between. */
const ENDS: Record<Stretch, readonly [from: Said, to: Said]> = {
  build: [RUNNING, LOCAL_MAIN],
  building: [RUNNING, LOCAL_MAIN],
  restart: [RUNNING, BUILT],
  adds: [BUILT, LOCAL_MAIN],
  upstream: [LOCAL_MAIN, UPSTREAM],
};

type BuiltCard = Omit<Card, "createdAt">;

type Subject = { commit: string; subject: string };

export type ChangesRead = {
  /** Null when this computer's checkout lacks one of the commits. */
  commits: number | null;
  /** Null when the notes could not be read. */
  notes: NotesBetween | null;
  /** The commits' own subjects, read only when there is no note to list. */
  subjects: readonly Subject[];
};

const line = (fact: Said) => saidMark(fact, "p");

/**
 * The body carries the last commit it lists (`listedTo`), so the card alone
 * says when its changes are in, after a restart too.
 */
const TO_MARK = "data-build-changes-to";

export function listedTo(body: string): string | null {
  return new RegExp(`${TO_MARK}="([0-9a-f]{7,40})"`).exec(body)?.[1] ?? null;
}

function rangeLine({ stretch, from, to }: BuildChangesAsk): string {
  const [first, last] = ENDS[stretch];
  const end = (name: Said, commit: string) => `${saidMark(name)} ${commit.slice(0, 7)}`;
  return `<p class="inf-mono inf-muted" ${TO_MARK}="${to}">${end(first, from)} <span aria-hidden="true">→</span> <span style="color:var(--accent)">${end(last, to)}</span></p>`;
}

function countLines(read: ChangesRead): string {
  const { commits, notes } = read;
  if (commits === null || !notes || notes.entries.length === 0) return "";
  const parts: { changes: SaidPart; commits: SaidPart } = {
    changes: saidPart("updateForkChangesSome", { count: notes.entries.length }),
    commits: saidPart("updateForkChangesFromCommits", { count: commits }),
  };
  const internal =
    notes.internal > 0
      ? ` ${saidMark(said("updateForkChangesInternal", { count: notes.internal }))}`
      : "";
  return `<p>${saidMark(said("updateForkChangesCount", parts))}${internal}</p>`;
}

function subjectList(subjects: readonly Subject[]): string {
  if (subjects.length === 0) return "";
  return `${line(said("updateForkChangesSubjects"))}<ul>${subjects
    .map(
      ({ commit, subject }) =>
        `<li><span class="inf-mono inf-muted">${commit}</span> ${escapeHtml(subject)}</li>`,
    )
    .join("")}</ul>`;
}

function changes({ stretch }: BuildChangesAsk, { notes, subjects }: ChangesRead): string {
  if (!notes)
    return `${saidMark(said("updateForkChangesUnreadable"), "p", 'class="inf-panel" style="border-color:var(--warn)"')}${subjectList(subjects)}`;
  if (notes.entries.length > 0)
    return areaGroups(notes.entries, (area) => stretch === "upstream" || area === "fork");
  return notes.internal > 0
    ? line(said("updateForkChangesOnlyInternal", { count: notes.internal }))
    : `${line(said("updateForkChangesNoNotes"))}${subjectList(subjects)}`;
}

export function buildChangesCard(ask: BuildChangesAsk, read: ChangesRead): BuiltCard {
  const title = TITLE[ask.stretch];
  const upstream = ask.stretch === "upstream";
  return {
    ...hostCard(
      {
        id: upstream ? UPSTREAM_CHANGES_CARD_ID : BUILD_CHANGES_CARD_ID,
        title: englishOf(title),
        meta: FIRSTMATE_CARD_META,
        body: [
          cardWordsMark([title]),
          rangeLine(ask),
          upstream ? line(said("updateForkChangesNotByBuild")) : "",
          countLines(read),
          changes(ask, read),
        ].join(""),
        actions: [],
      },
      { note: true },
    ),
    // The press asked for it, so its arrival notifies nobody.
    appNote: true,
  };
}

export type BuildChangesCards = {
  /** The card service, narrowed to what this one needs. */
  get: (id: string) => Card | undefined;
  put: (card: Card) => void;
  takeDown: (id: string, resolution: string) => void;
  showOpenCard: (id: string) => void;
};

export class BuildChanges {
  private readonly notes: NotesReader;
  /** The last press: an earlier one still reading then brings up nothing. */
  private asked = 0;

  constructor(
    private readonly options: {
      /** The checkout this build was made from and its commit; null for any other app. */
      build: { repo: string; commit: string } | null;
      cards: BuildChangesCards;
      now: () => number;
    },
  ) {
    this.notes = createNotesReader((args, input) =>
      this.git(args, input === undefined ? {} : { input }),
    );
  }

  private git(args: string[], options: { input?: string } = {}): Promise<string> {
    const { build } = this.options;
    if (!build) throw new Error("This copy of Infinitary is not a build of the fork.");
    return git(build.repo, args, { ...options, trim: false });
  }

  /** Puts the pressed stretch's card in front: the one already open when it lists the same. */
  async show(ask: BuildChangesAsk): Promise<{ cardId: string }> {
    const own = ++this.asked;
    const card = buildChangesCard(...(await this.read(ask)));
    if (own === this.asked) {
      const { cards, now } = this.options;
      const open = cards.get(card.id);
      if (open?.body !== card.body || open.title !== card.title)
        cards.put({ ...card, createdAt: now() });
      cards.showOpenCard(card.id);
    }
    return { cardId: card.id };
  }

  private async read(ask: BuildChangesAsk): Promise<[BuildChangesAsk, ChangesRead]> {
    const [from, to] = await Promise.all([this.whole(ask.from), this.whole(ask.to)]);
    if (!from || !to) return [ask, { commits: null, notes: null, subjects: [] }];
    const [commits, notes] = await Promise.all([
      this.git(["rev-list", "--count", `${from}..${to}`]).then(Number),
      this.notes(from, to).catch((error: unknown) => {
        console.warn("[update] could not read the change notes:", error);
        return null;
      }),
    ]);
    const listed = notes !== null && (notes.entries.length > 0 || notes.internal > 0);
    const subjects = listed ? [] : await this.subjects(`${from}..${to}`);
    return [
      { ...ask, from, to },
      { commits, notes, subjects },
    ];
  }

  /** The whole id of a commit the graph named by its short one, or null when the checkout lacks it. */
  private async whole(commit: string): Promise<string | null> {
    if (!this.options.build) throw new Error("This copy of Infinitary is not a build of the fork.");
    try {
      return (await this.git(["rev-parse", "--verify", `${commit}^{commit}`])).trim();
    } catch {
      return null;
    }
  }

  private async subjects(range: string): Promise<Subject[]> {
    const log = await this.git(["log", "--no-merges", "--format=%H%x1f%s", range]);
    return log
      .split("\n")
      .filter(Boolean)
      .map((entry) => {
        const [commit = "", subject = ""] = entry.split("\u001f");
        return { commit: commit.slice(0, 7), subject };
      });
  }

  /**
   * Takes down a card whose changes are in: a build's once this build holds
   * them, which only a start changes, and upstream's once a sync brought them
   * into main.
   */
  start(ticker: { register: (name: string, everyMs: number, run: () => void) => unknown }): void {
    const { build } = this.options;
    if (!build) return;
    void this.takeDownIn(BUILD_CHANGES_CARD_ID, build.commit, "The build with these changes runs");
    const synced = () =>
      void this.takeDownIn(UPSTREAM_CHANGES_CARD_ID, MAIN, "A sync brought these changes in");
    synced();
    ticker.register("upstream-changes-card", EVERY_MS, synced);
  }

  private async takeDownIn(id: string, holder: string, resolution: string): Promise<void> {
    const { cards } = this.options;
    const body = cards.get(id)?.body;
    const to = body && listedTo(body);
    if (!to) return;
    try {
      await this.git(["merge-base", "--is-ancestor", to, holder]);
    } catch {
      return;
    }
    // Replaced while git answered: the card now up lists something else.
    if (cards.get(id)?.body === body) cards.takeDown(id, resolution);
  }
}
