import * as m from "@shared/i18n/messages.generated";
import { frameMountUrl } from "@shared/plugins/frameDocument";
import { flushSync } from "react-dom";
import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { panelRail } from "../../src/renderer/src/plugins/panelRail";
import { shown } from "./devicesTab";
import { NOTES, notesWindow } from "./notesPanel";
import { openSize, openWindow } from "./window";

/**
 * Command search opens on what works now (INF-17677): on an empty stage, where
 * every card command is refused, it lists only the commands that can run, and
 * typing still finds each of the others, with why it cannot run. The command
 * that does Escape's work is listed by what it does, and Cancel finds it.
 *
 * A panel's command joins the list when its panel says it shows while search is
 * already open (INF-1106): on a slow computer ⌘K came before the Tasks panel's
 * page had read its board, and Find a task stayed off the list until search
 * closed. A page leaves a panel's frame empty, so the test says it for Tasks. A
 * panel of the captain's own shows by its presence rule instead, which the home
 * tells the window (docs/keyboard.md, "A panel's commands").
 */

/** The captain's Notes panel, whose rule does not hold yet, with a command that presses its search. */
const WAITING_NOTES: typeof NOTES = {
  ...NOTES,
  present: false,
  header: [{ id: "search", icon: "search", label: "Search notes" }],
  commands: [{ id: "find", label: "Find a note", presses: "search" }],
};

const rows = () => [...document.querySelectorAll<HTMLElement>('[role="option"][data-command]')];
const row = (id: string) => document.querySelector<HTMLElement>(`[data-command="${id}"]`);

test("command search opens on the commands that can run, and words find the rest with their reasons", async () => {
  const bridge = notesWindow(
    () => ({ mountId: "notes-1", url: frameMountUrl("notes-1") }),
    WAITING_NOTES,
  );
  await openSize();
  await openWindow(bridge);
  await shown("[data-prompt-dock] textarea");
  bridge.push("inf:keyboard:command", { command: "commands.search" });
  const field = (await shown("[data-command-search] input")) as HTMLInputElement;

  // Section: untyped, every row can run, and a card command, with no card up, is not there.
  await expect.poll(() => rows().length).toBeGreaterThan(20);
  expect(document.querySelectorAll("[data-command-refusal]")).toHaveLength(0);
  expect(rows().filter((each) => each.ariaDisabled === "true")).toEqual([]);
  expect(row("cards.next")).toBeNull();
  expect(row("focus.main-message")).not.toBeNull();

  // Each panel's answer is drawn and read in one step: the window is still loading,
  // and a redraw for anything else would bring the row in without the answer's help.
  // Section: Find a task waits for the Tasks panel, and appears once the panel says it shows.
  expect(row("panel:now/board")).not.toBeNull();
  expect(row("panel:now/find")).toBeNull();
  flushSync(() => panelRail.show("now", true, true));
  expect(row("panel:now/find")).not.toBeNull();
  flushSync(() => panelRail.show("now", false, true));
  expect(row("panel:now/find")).toBeNull();

  // Section: Find a note appears once the Notes panel's own rule holds.
  expect(row("panel:notes/find")).toBeNull();
  const shows = { extensions: [{ ...WAITING_NOTES, present: true }] };
  flushSync(() => bridge.push("inf:plugins:personal", shows));
  expect(row("panel:notes/find")).not.toBeNull();

  // Section: its words find the card command, with its reason.
  await userEvent.fill(field, m.commandCardsNext());
  await expect.poll(() => row("cards.next")?.ariaDisabled).toBe("true");
  expect(row("cards.next")?.querySelector("[data-command-refusal]")?.textContent).not.toBe("");

  // Section: Escape's command says what it does, and its old name still finds it.
  await userEvent.fill(field, "cancel");
  await expect.poll(() => row("cancel")?.textContent).toBe("Close or go back");

  // Section: with the words gone, it lists what can run again.
  await userEvent.fill(field, "");
  await expect.poll(() => row("cards.next")).toBeNull();
  expect(document.querySelectorAll("[data-command-refusal]")).toHaveLength(0);
});
