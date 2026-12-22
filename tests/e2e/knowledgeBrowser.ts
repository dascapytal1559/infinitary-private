import type { FrameLocator, Locator, Page } from "@playwright/test";
import knowledgeManifest from "../../src/panels/knowledge/manifest.json" with { type: "json" };
import { bodyIn, frameIn } from "./frames";
import { holdFrames } from "./heldFrames";

/**
 * Settings → Knowledge (docs/knowledge.md, "Settings → Knowledge"): the list
 * page Settings' registries share, filled with the Knowledge panel's graph
 * and inspectors, and read by its stable hooks - a concept by its id, a
 * connection by its id, a row, a view, an inspector section - never by its
 * words. Every spec that reads it goes through here.
 */

/** The app's own Knowledge panel, whose rows and header open Settings → Knowledge. */
export const KNOWLEDGE_PANEL = "knowledge";

/** Its one command: opens Settings at its Knowledge tab with focus on the shown tab's own stop. */
export const OPEN_KNOWLEDGE = "settings.knowledge";

/** Its title, as its manifest names it: its section's name and its header's first words. */
export const KNOWLEDGE_TITLE = knowledgeManifest.title;

export function knowledgePanel(page: Page): Locator {
  return page.locator(`[data-side-panel="${KNOWLEDGE_PANEL}"]`);
}

/** The Knowledge panel's header: its title, collapsed its summary beside it, and its buttons. */
export function knowledgeHeader(page: Page): Locator {
  return knowledgePanel(page).locator("header");
}

/** The header's chevron, which expands the panel while it is collapsed. */
export function knowledgeChevron(page: Page): Locator {
  return knowledgePanel(page).locator("[data-side-panel-chevron]");
}

/**
 * The header's Open Knowledge, which opens Settings → Knowledge on its
 * Directions. It names no card of the panel's, so the header draws it only
 * while the panel is expanded (`PanelHeaderButtons`).
 */
export function knowledgeOpen(page: Page): Locator {
  return knowledgePanel(page).locator('[data-panel-header-button="open"] button');
}

/** The Settings → Knowledge page; there is never a second. */
export function browserCard(page: Page): Locator {
  return page.locator("[data-knowledge-settings]");
}

/** Every Knowledge page drawn now: one while Settings shows it, none otherwise. */
export function browsersOnStage(page: Page): Locator {
  return page.locator("[data-knowledge-settings]");
}

export function browser(page: Page): Locator {
  return page.locator("[data-knowledge-browser]");
}

/** The graph's drawing: one Tab stop, the concepts its options. */
export function graph(page: Page): Locator {
  return browser(page).locator("[data-knowledge-drawing]");
}

export function concept(page: Page, id: string): Locator {
  return browser(page).locator(`[data-knowledge-node="${id}"]`);
}

/** A connection's line on the graph, by its id (`claim:<finding>`, `context:<from>:<to>`). */
export function connection(page: Page, id: string): Locator {
  return browser(page).locator(`[data-knowledge-connection="${id}"]`);
}

/**
 * A row by what it names: the list's rows (a rule, a finding, a concept) and
 * the graph's Connections list, whose ids start `claim:` or `context:`. The
 * rules' overview names a few rules again under Changed most often; those
 * are not the list's.
 */
export function row(page: Page, id: string): Locator {
  return browser(page).locator(
    `:is([data-list-pane] [data-list-row="${id}"], [data-knowledge-row="${id}"])`,
  );
}

/** The list's rows, in the view shown: rules, findings or concepts. */
export function listRows(page: Page): Locator {
  return browser(page).locator("[data-list-pane] [data-list-row]");
}

/** The list's Find field. */
export function find(page: Page): Locator {
  return browser(page).locator("[data-list-find]");
}

export function tab(page: Page, name: "graph" | "concepts" | "findings" | "directions"): Locator {
  return browser(page).locator(`[data-knowledge-tab="${name}"]`);
}

export function inspector(page: Page): Locator {
  return browser(page).locator("[data-knowledge-inspector]");
}

export function section(page: Page, name: "overview" | "evidence" | "history" | "used"): Locator {
  return browser(page).locator(`[data-knowledge-section="${name}"]`);
}

/** The camera as the drawing states it: yaw and pitch in radians, zoom as a fraction. */
export async function camera(page: Page): Promise<{ yaw: number; pitch: number; zoom: number }> {
  const [yaw = 0, pitch = 0, zoom = 0] = (
    (await graph(page).getAttribute("data-knowledge-camera")) ?? ""
  )
    .split(",")
    .map(Number);
  return { yaw, pitch, zoom };
}

/** Where a concept is drawn: its projected place and depth. */
export async function drawnAt(
  page: Page,
  id: string,
): Promise<{ x: number; y: number; depth: number }> {
  const node = concept(page, id);
  return {
    x: Number(await node.getAttribute("data-x")),
    y: Number(await node.getAttribute("data-y")),
    depth: Number(await node.getAttribute("data-depth")),
  };
}

/**
 * What holds the keyboard's focus inside the browser's page: a hook naming
 * the element, or null when the window's focus is not in the page.
 */
export async function focusInBrowser(page: Page): Promise<string | null> {
  if ((await browser(page).count()) === 0) return null;
  const inside = await browser(page).evaluate((root) =>
    root.contains(root.ownerDocument.activeElement),
  );
  if (!inside) return null;
  return browser(page).evaluate((root) => {
    const active = root.ownerDocument.activeElement;
    if (!active) return null;
    if (active.matches("[data-list-find]")) return "find";
    if (active.matches("[data-list-back]")) return "back";
    for (const name of [
      "data-list-row",
      "data-knowledge-row",
      "data-knowledge-tab",
      "data-knowledge-section",
      "data-knowledge-heading",
      "data-knowledge-scope-select",
    ]) {
      const value = active.getAttribute(name);
      if (value !== null) return `${name.replace(/^data-(knowledge|list)-/, "")}:${value}`;
    }
    if (active.matches("[data-knowledge-drawing]")) return "graph";
    return active.tagName.toLowerCase();
  });
}

/**
 * Holds the animation frames the browser's page asks for until `release`
 * runs them, in the order they were asked for (`holdFrames`): a virtual
 * Mac's hidden window drew the frame a tab's key had asked for after focus
 * had moved on to a finding row (INF-699).
 */
export function holdBrowserFrames(page: Page): Promise<{ release: () => Promise<void> }> {
  return holdFrames(browser(page));
}

/**
 * A pointer's drag on the graph, dispatched in the browser's own page as
 * pointer events: Chromium hands a hidden window's native pointer to a
 * sandboxed frame unreliably (docs/architecture.md, sharp edges). `button`
 * 0 is the left button, 2 the right.
 */
export async function dragGraph(
  page: Page,
  dx: number,
  dy: number,
  button: 0 | 2 = 0,
  from: { x: number; y: number } = { x: 24, y: 24 },
): Promise<{ contextMenuSuppressed: boolean }> {
  return graph(page).evaluate(
    (svg, { dx, dy, button, from }) => {
      const box = svg.getBoundingClientRect();
      const at = (x: number, y: number) => ({
        clientX: box.left + x,
        clientY: box.top + y,
        button,
        buttons: button === 2 ? 2 : 1,
        pointerId: 7,
        pointerType: "mouse",
        bubbles: true,
        cancelable: true,
        composed: true,
      });
      // The press lands on whatever is drawn there: a concept, a line or the drawing.
      const pressed =
        svg.ownerDocument.elementFromPoint(box.left + from.x, box.top + from.y) ?? svg;
      pressed.dispatchEvent(new PointerEvent("pointerdown", at(from.x, from.y)));
      const steps = 8;
      for (let i = 1; i <= steps; i++) {
        svg.dispatchEvent(
          new PointerEvent("pointermove", at(from.x + (dx * i) / steps, from.y + (dy * i) / steps)),
        );
      }
      svg.dispatchEvent(new PointerEvent("pointerup", at(from.x + dx, from.y + dy)));
      const menu = new MouseEvent("contextmenu", {
        clientX: box.left + from.x + dx,
        clientY: box.top + from.y + dy,
        button: 2,
        bubbles: true,
        cancelable: true,
      });
      svg.dispatchEvent(menu);
      return { contextMenuSuppressed: menu.defaultPrevented };
    },
    { dx, dy, button, from },
  );
}

/** A click on a concept's dot, dispatched in the page as a press that does not move. */
export async function clickConcept(page: Page, id: string): Promise<void> {
  await concept(page, id)
    .locator("[data-knowledge-hit]")
    .evaluate((hit) => {
      const box = hit.getBoundingClientRect();
      const init = {
        clientX: box.left + box.width / 2,
        clientY: box.top + box.height / 2,
        button: 0,
        buttons: 1,
        pointerId: 8,
        pointerType: "mouse",
        bubbles: true,
        cancelable: true,
        composed: true,
      };
      hit.dispatchEvent(new PointerEvent("pointerdown", init));
      hit.dispatchEvent(new PointerEvent("pointerup", init));
    });
}

/**
 * A wheel turn over the graph, dispatched in the page: whether the page
 * took it (`taken`, its default prevented) and so did not scroll the card.
 */
export async function wheelOnGraph(
  page: Page,
  deltaY: number,
  modifiers: { ctrlKey?: boolean; metaKey?: boolean } = {},
): Promise<{ taken: boolean }> {
  return graph(page).evaluate(
    (svg, { deltaY, modifiers }) => {
      const box = svg.getBoundingClientRect();
      const wheel = new WheelEvent("wheel", {
        deltaY,
        clientX: box.left + 30,
        clientY: box.top + 30,
        bubbles: true,
        cancelable: true,
        ...modifiers,
      });
      svg.dispatchEvent(wheel);
      return { taken: wheel.defaultPrevented };
    },
    { deltaY, modifiers },
  );
}

/**
 * Presses a control in the browser's page as a click does, dispatched in
 * the page itself: Chromium hands a hidden window's focus to and from a
 * native click into a sandboxed frame unreliably.
 */
export async function pressIn(control: Locator): Promise<void> {
  await control.evaluate((element) => (element as HTMLElement).click());
}

/**
 * Presses the Graph link in the Knowledge panel as the captain's click
 * does: the click gives the panel's page the window's focus - Settings opens
 * only from his own click or key in it - and presses the link, dispatched in the page itself.
 */
export async function pressKnowledgeGraph(page: Page): Promise<void> {
  await frameIn(knowledgePanel(page)).focus();
  await bodyIn(knowledgePanel(page))
    .locator('[data-knowledge-open="graph"]')
    .evaluate((row) => (row as HTMLElement).click());
}

/** The collapsed count beside the title, through the same owner as other panel summaries. */
export function knowledgeSummary(page: Page): Locator {
  return knowledgePanel(page).locator("[data-panel-summary]");
}

/**
 * Project applicability filters only the rules, in their overview; the graph
 * stays captain-owned. Esc first puts any open entry away for the overview.
 */
export async function filterDirections(page: Page, scope: string): Promise<void> {
  await pressIn(tab(page, "directions"));
  const select = browser(page).locator("[data-knowledge-scope-select]");
  if ((await select.count()) === 0)
    await browser(page).locator('[data-list-pane] [data-list-row][tabindex="0"]').press("Escape");
  await select.selectOption(scope);
}

/** The knowledge references a card body's frame linked, in the order the body writes them. */
export function linkedReferences(frame: FrameLocator): Locator {
  return frame.locator("a[data-inf-entry]");
}

export function reference(frame: FrameLocator, id: string): Locator {
  return frame.locator(`a[data-inf-entry="${id}"]`);
}

export function askAboutThis(page: Page): Locator {
  return browser(page).locator("[data-knowledge-ask]");
}

/** One thing an earlier revision says beside the current one, in the inspector's comparison. */
export function compareRow(
  page: Page,
  name: "title" | "conditions" | "explanation" | "sources",
): Locator {
  return browser(page).locator(`[data-knowledge-compare-row="${name}"]`);
}

/** The revision the inspector reads now, as it states it. */
export async function revisionRead(page: Page): Promise<number> {
  return Number(await inspector(page).getAttribute("data-knowledge-revision-read"));
}

/** A task record's Knowledge used row: one entry, by the revision the work used. */
export function recordUse(record: FrameLocator, id: string, revision: number): Locator {
  return record.locator(`[data-record-use="${id}@${revision}"]`);
}
