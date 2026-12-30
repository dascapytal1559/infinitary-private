// The fork's own commands, which `keyboardCommands.ts` spreads where command search lists each.
import * as m from "./i18n/messages.generated.ts";
import { type CommandRisk, type KeyboardCommand, searchWords } from "./keyboardCommandShape.ts";

/** A window command with no key of its own, chosen by name in command search. */
function chosenByName(label: () => string, words: () => string, risk: CommandRisk) {
  return {
    get label() {
      return label();
    },
    scope: "window",
    runs: "shell",
    repeat: false,
    risk,
    keys: [],
    get searchWords() {
      return searchWords(words());
    },
  } as const satisfies KeyboardCommand;
}

export const SHOW_ALL_COMMAND = {
  // Every card put aside comes back that the project focus lets through, and
  // the card view stays as set.
  "cards.show-all": {
    get label() {
      return m.commandCardsShowAll();
    },
    get searchWords() {
      return searchWords(m.commandCardsShowAllWords());
    },
    scope: "window",
    runs: "shell",
    repeat: false,
    risk: "view",
    keys: [],
  },
} as const satisfies Record<string, KeyboardCommand>;

export const DO_NOT_DISTURB_COMMAND = {
  // The moon in the card's head (docs/renderer.md, "Do not disturb"): turns it on and off.
  "cards.do-not-disturb": {
    get label() {
      return m.commandCardsDoNotDisturb();
    },
    scope: "window",
    runs: "shell",
    repeat: false,
    risk: "view",
    keys: [{ key: "d", meta: true, shift: true }],
    get searchWords() {
      return searchWords(m.commandCardsDoNotDisturbWords());
    },
  },
} as const satisfies Record<string, KeyboardCommand>;

export const PROGRAM_NOTICE_COMMAND = {
  // The program update notice, reached by name; opening it runs no updater.
  "updates.programs": {
    get label() {
      return m.commandUpdatesPrograms();
    },
    scope: "window",
    runs: "shell",
    repeat: false,
    risk: "navigate",
    keys: [],
    get searchWords() {
      return searchWords(m.commandUpdatesProgramsWords());
    },
  },
} as const satisfies Record<string, KeyboardCommand>;

export const KNOWLEDGE_SETTINGS_COMMAND = {
  "settings.knowledge": chosenByName(
    m.commandPanelKnowledgeOpen,
    m.commandPanelKnowledgeOpenWords,
    "navigate",
  ),
} as const satisfies Record<string, KeyboardCommand>;

export const PROJECT_GROUPING_COMMAND = {
  "crew-grouping.computer-project": {
    get label() {
      return m.commandCrewGroupingComputerProject();
    },
    scope: "window",
    runs: "shell",
    repeat: false,
    risk: "view",
    keys: [],
    get searchWords() {
      return searchWords(m.commandCrewGroupingComputerProjectWords());
    },
  },
} as const satisfies Record<string, KeyboardCommand>;
