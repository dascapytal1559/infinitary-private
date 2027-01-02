import type { Card, CardMessage, RevisionTarget } from "@shared/cards";
import * as m from "@shared/i18n/messages.generated";
import { revisionLineParts } from "@shared/threadLines";
import {
  createContext,
  Fragment,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useShellStore } from "../app/store";
import { focusWithRing } from "../design/focus";
import { useOpenedInView } from "./openedInView";

export type RevealBody = (offer: string, start: number, keyboard: boolean) => Promise<boolean>;
type Navigation = {
  offerId?: string;
  body: React.MutableRefObject<RevealBody | null>;
  returnFocus: () => boolean;
  go: (
    message: CardMessage,
    target: RevisionTarget,
    opener: HTMLElement,
    keyboard: boolean,
  ) => Promise<boolean | undefined>;
};
const Context = createContext<Navigation | null>(null);
export const useRevisionNavigation = () => useContext(Context);

/** The open card's author, for a thread drawn beside it; a past card's thread waits on nobody. */
export const WaitingAuthor = createContext<Card["author"] | undefined>(undefined);

const scrolling = new WeakMap<HTMLElement, () => void>();
/** A place a revision step goes to stays lit for a second; going there again within it starts a new second. */
const lit = new WeakMap<HTMLElement, number>();
function lightPlace(place: HTMLElement): void {
  window.clearTimeout(lit.get(place));
  place.setAttribute("data-revision-highlight", "");
  lit.set(
    place,
    window.setTimeout(() => place.removeAttribute("data-revision-highlight"), 1000),
  );
}
/** The shell's height measurement preserves scrollTop; it cancels native smooth scrolling.
 * Drive this one deliberate scroll on the frame clock instead, using the surface duration. */
function scrollRevision(
  scroller: HTMLElement,
  top: number,
  admitted: () => boolean = () => true,
  settled: () => void = () => {},
): void {
  scrolling.get(scroller)?.();
  const value = getComputedStyle(scroller).getPropertyValue("--dur-med").trim();
  const duration = (Number.parseFloat(value) || 0) * (value.endsWith("ms") ? 1 : 1000);
  const from = scroller.scrollTop;
  const to = Math.max(0, Math.min(top, scroller.scrollHeight - scroller.clientHeight));
  if (!duration) {
    scroller.scrollTop = to;
    settled();
    return;
  }
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    scroller.removeEventListener("wheel", stop);
    scrolling.delete(scroller);
    settled();
  };
  scrolling.set(scroller, stop);
  scroller.addEventListener("wheel", stop, { once: true, passive: true });
  const began = performance.now();
  const move = (now: number) => {
    if (!scroller.isConnected || !admitted()) {
      stop();
      return;
    }
    const t = Math.min(1, (now - began) / duration);
    scroller.scrollTop = from + (to - from) * (1 - (1 - t) ** 3);
    if (t < 1) frame = requestAnimationFrame(move);
    else stop();
  };
  frame = requestAnimationFrame(move);
}

/** Only this card's scroller moves; the frame and the thread never scroll themselves. `settled` runs once that scroll is over, stopped or not. */
export function revealInCard(
  element: HTMLElement,
  top = 0,
  keyboard = false,
  admitted: () => boolean = () => true,
  settled?: () => void,
): boolean {
  const card = element.closest<HTMLElement>("[data-response-card]");
  const scroll = card?.querySelector<HTMLElement>("[data-card-body]");
  if (!scroll) return false;
  const rect = element.getBoundingClientRect();
  const scale = element.offsetWidth ? rect.width / element.offsetWidth : 1;
  const context = Number.parseFloat(getComputedStyle(scroll).getPropertyValue("--space-6")) || 24;
  const y =
    scroll.scrollTop + rect.top - scroll.getBoundingClientRect().top + top * scale - context;
  scrollRevision(scroll, y, admitted, settled);
  if (keyboard && !(element instanceof HTMLIFrameElement)) {
    element.tabIndex = -1;
    focusWithRing(element, { preventScroll: true });
  }
  return true;
}

export function RevisionNavigation({
  cardId,
  offerId,
  active,
  onOpen,
  children,
}: {
  cardId: string;
  offerId?: string;
  active: boolean;
  onOpen?: () => void;
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const body = useRef<RevealBody | null>(null);
  const origin = useRef<HTMLElement | null>(null);
  const request = useRef(0);
  const selected = useRef<{ message: number; target: number } | null>(null);
  const latest = useRef({ offerId, active });
  latest.current = { offerId, active };
  const messages = useShellStore((s) => s.threads[cardId]);
  const value = useMemo<Navigation>(
    () => ({
      offerId,
      body,
      returnFocus: () => {
        const link = origin.current;
        origin.current = null;
        if (!link?.isConnected || !latest.current.active) return false;
        focusWithRing(link, { preventScroll: true });
        return true;
      },
      go: async (message, target, opener, keyboard) => {
        const attempt = ++request.current;
        if (
          !latest.current.active ||
          !message.revision?.released ||
          !message.revisionShown ||
          message.revisionShown?.offerId !== latest.current.offerId
        )
          return undefined;
        selected.current = { message: message.id, target: target.id };
        const current = message.revisionShown.targets.find((t) => t.id === target.id);
        if (!current) return false;
        // The newest navigation owns the way back from its start: the body
        // puts the keyboard on its destination before the reveal settles
        // here, and an Escape from there returns to this link, never an
        // earlier one.
        origin.current = keyboard ? opener : null;
        let found = false;
        if (current.region === "body" && current.start !== undefined) {
          found =
            (await body.current?.(message.revisionShown.offerId, current.start, keyboard)) ?? false;
        } else {
          const selector =
            current.region === "buttons"
              ? "[data-card-actions]"
              : current.region === "title"
                ? "[data-card-title]"
                : "[data-card-body]";
          const place = root.current?.querySelector<HTMLElement>(selector);
          if (place) {
            if (current.region === "whole" || current.region === "preview") {
              scrollRevision(
                place,
                0,
                () => latest.current.offerId === offerId && latest.current.active,
              );
            } else if (current.region === "title") {
              const body = place.closest<HTMLElement>("[data-card-body]");
              if (body) body.scrollTop = 0;
            }
            if (keyboard) {
              place.tabIndex = -1;
              focusWithRing(place, { preventScroll: true });
            }
            found = true;
            place.setAttribute("data-revision-destination", "");
            lightPlace(place);
          }
        }
        if (attempt !== request.current || latest.current.offerId !== message.revisionShown.offerId)
          return undefined;
        if (!found && keyboard) {
          origin.current = null;
          focusWithRing(opener, { preventScroll: true });
        }
        return found;
      },
    }),
    [offerId],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new offer invalidates the return destination
  useEffect(() => {
    origin.current = null;
  }, [offerId]);
  useEffect(() => {
    const host = root.current;
    if (!host) return;
    const next = () => {
      if (!active) return;
      const lists =
        messages?.filter(
          (message) => message.revision?.released && message.revision.targets.length,
        ) ?? [];
      const row = lists.find((message) => message.id === selected.current?.message) ?? lists.at(-1);
      const targets = row?.revision?.targets;
      if (!row || !targets?.length) return;
      const previous =
        row.id === selected.current?.message
          ? targets.findIndex((t) => t.id === selected.current?.target)
          : -1;
      const target = targets[(previous + 1) % targets.length]!;
      onOpen?.();
      const reach = (tries: number) => {
        const link = host.querySelector<HTMLButtonElement>(
          `[data-revision-link="${row.id}:${target.id}"]`,
        );
        if (link) {
          link.click();
          return;
        }
        const more = host.querySelector<HTMLButtonElement>(`[data-revision-more="${row.id}"]`);
        if (more?.getAttribute("aria-expanded") === "false") more.click();
        if (tries) requestAnimationFrame(() => reach(tries - 1));
      };
      requestAnimationFrame(() => reach(6));
    };
    host.addEventListener("fm-next-revision", next);
    return () => host.removeEventListener("fm-next-revision", next);
  }, [active, messages, onOpen]);
  return (
    <Context.Provider value={value}>
      <div
        ref={root}
        data-revision-navigation=""
        style={{ display: "contents" }}
        onKeyDownCapture={(e) => {
          if (
            e.key === "Escape" &&
            origin.current &&
            e.target instanceof HTMLElement &&
            e.target.matches("[data-revision-destination]")
          ) {
            if (value.returnFocus()) {
              e.preventDefault();
              e.stopPropagation();
            }
          }
        }}
      >
        {children}
      </div>
    </Context.Provider>
  );
}

/**
 * A revision's line (docs/card-threads.md, "Links on a revision"), then
 * `after`, such as the line's time. Closed it is one line, cut at the row's
 * width; opened it says every place it changed, each pressed to go there.
 * Held back with its version, it links nowhere yet.
 */
export function RevisionLine({ message, after }: { message: CardMessage; after?: ReactNode }) {
  const navigation = useRevisionNavigation();
  const [open, setOpen] = useState(false);
  const [missing, setMissing] = useState(false);
  const fold = useRef<HTMLButtonElement>(null);
  const whole = useRef<HTMLSpanElement>(null);
  useOpenedInView(open, fold, whole);
  const author = useContext(WaitingAuthor);
  const revision = message.revision;
  const released = revision?.released === true;
  const parts = revisionLineParts(message, open);
  if (!parts) return null;
  const go = async (target: RevisionTarget, opener: HTMLElement, keyboard: boolean) => {
    const shown = await navigation?.go(message, target, opener, keyboard);
    if (shown !== undefined) setMissing(!shown);
  };
  // An unreleased version of a crewmate's writing is the one the stage holds back until its
  // turn ends (`CardRelease`). The first mate's own can show at once, so it says nothing.
  const waits = !released && (message.contributor?.actor ?? author) === "crewmate";
  return (
    <div className="revision-line" {...(released ? { "data-revision-links": message.id } : {})}>
      <div className="revision-row">
        {/* One button in both states, so the keyboard stays on it as it opens and closes. */}
        <button
          ref={fold}
          type="button"
          className="revision-fold"
          data-revision-more={message.id}
          aria-expanded={open}
          aria-label={open ? m.cardRevisionShowFewer() : undefined}
          onClick={() => setOpen(!open)}
        >
          <span data-thread-settings-caret="" aria-hidden="true" />
          {!open && <span data-revision-line="">{parts.map((part) => part.text).join("")}</span>}
        </button>
        {open ? (
          <span ref={whole}>
            <span data-revision-line="">
              {parts.map((part, at) => {
                const target = part.kind === "place" ? part.target : undefined;
                // biome-ignore lint/suspicious/noArrayIndexKey: a line's runs keep their order.
                if (!released || !target) return <Fragment key={at}>{part.text}</Fragment>;
                return (
                  // An anchor, not a button: a long heading wraps within the sentence.
                  <a
                    // biome-ignore lint/suspicious/noArrayIndexKey: as above.
                    key={at}
                    href={`#change-${target.id}`}
                    draggable={false}
                    data-revision-link={`${message.id}:${target.id}`}
                    className="revision-link"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => {
                      e.preventDefault();
                      void go(target, e.currentTarget, e.detail === 0);
                    }}
                    // A middle press fires auxclick; left to the browser it would open a window.
                    onAuxClick={(e) => e.preventDefault()}
                  >
                    {part.text}
                  </a>
                );
              })}
            </span>
            {after}
          </span>
        ) : (
          after
        )}
      </div>
      {waits && <span data-revision-waits="">{m.cardRevisionWaits()}</span>}
      {missing && <span role="status">{m.cardRevisionAreaGone()}</span>}
    </div>
  );
}
