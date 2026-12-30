import { appendFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { GateAction } from "@shared/actionGate";
import { AXI_KEY_ENV } from "../axi/names";
import type { TaskShell } from "../session/session";

/**
 * The part of the crew's command guard (docs/agents-reach.md, "Mac commands a
 * crewmate's shell refuses") that no stand-in on the search path can hold:
 * `kill` is built into the shell, so a `kill` that takes its process numbers
 * from a `pgrep` or `ps` search shows only in the command's text.
 *
 * It follows those numbers through the plain ways a shell carries them - a
 * substitution, a variable, a loop, `read`, `xargs` - and nothing else: text in
 * quotes or a here-document is another shell's, often on a server or in a
 * virtual machine. A line it cannot read runs, since the guard stops an
 * accident, not an intent.
 */

type Word = {
  text: string;
  variables: string[];
  /** Command and process substitutions, whose output the word holds. */
  outputs: Script[];
  /** Array values, `(a b)`, whose words the word holds. */
  arrays: Script[];
};
type Command = { words: Word[]; start: number; end: number };
type Pipeline = Command[];
type Script = Pipeline[];

const VARIABLE = /^\$[=^~]*([A-Za-z_]\w*)/;
const EXPANSION = /^\$\{(?:\([^)]*\))?[=^~#!]*([A-Za-z_]\w*)?/;

class Reader {
  private at = 0;

  constructor(private readonly line: string) {}

  /** The script from here to the `)` that closes it, or to the line's end. */
  script(nested = false): Script {
    const script: Script = [];
    let pipeline: Pipeline = [];
    let words: Word[] = [];
    let word: Word | undefined;
    let start = this.at;
    let depth = 0;
    let hereDocuments: { tag: string; tabs: boolean }[] = [];
    const current = (): Word => {
      word ??= { text: "", variables: [], outputs: [], arrays: [] };
      return word;
    };
    const endWord = () => {
      if (word) words.push(word);
      word = undefined;
    };
    const endCommand = (length: number, joined = false) => {
      endWord();
      if (words.length > 0) pipeline.push({ words, start, end: this.at });
      words = [];
      if (!joined && pipeline.length > 0) {
        script.push(pipeline);
        pipeline = [];
      }
      this.at += length;
      start = this.at;
    };
    while (this.at < this.line.length) {
      const rest = this.line.slice(this.at, this.at + 3);
      const char = rest.charAt(0);
      if (char === "\n") {
        endCommand(1);
        for (const { tag, tabs } of hereDocuments) this.skipHereDocument(tag, tabs);
        hereDocuments = [];
        start = this.at;
      } else if (char === " " || char === "\t") {
        endWord();
        this.at++;
      } else if (char === "#" && !word) {
        const end = this.line.indexOf("\n", this.at);
        this.at = end < 0 ? this.line.length : end;
      } else if (rest.startsWith("<<") && rest !== "<<<") {
        endWord();
        const opened = /^<<(-?)[ \t]*(?:'([^']*)'|"([^"]*)"|\\?([\w.-]+))/.exec(
          this.line.slice(this.at),
        );
        if (!opened) throw new Error("a here-document with no tag");
        hereDocuments.push({
          tag: opened[2] ?? opened[3] ?? opened[4] ?? "",
          tabs: opened[1] === "-",
        });
        this.at += opened[0].length;
      } else if (rest.startsWith("<(") || rest.startsWith(">(")) {
        this.at += 2;
        current().outputs.push(this.script(true));
      } else if (char === "<" || char === ">" || rest.startsWith("&>")) {
        endWord();
        this.at += /^(?:&>>?|<<<|[<>][<>&|]?)/.exec(rest)?.[0].length ?? 1;
      } else if (char === "|") {
        const or = rest.startsWith("||");
        endCommand(or || rest.startsWith("|&") ? 2 : 1, !or);
      } else if (char === ";" || char === "&") {
        endCommand(1);
      } else if (char === "(") {
        if (word?.text.endsWith("=")) {
          this.at++;
          word.arrays.push(this.script(true));
        } else {
          depth++;
          endCommand(1);
        }
      } else if (char === ")") {
        if (nested && depth === 0) {
          endCommand(1);
          return script;
        }
        depth = Math.max(0, depth - 1);
        endCommand(1);
      } else {
        this.piece(current());
      }
    }
    if (nested) throw new Error("a substitution that never closes");
    endCommand(0);
    return script;
  }

  /** One quoted run, expansion or plain character of a word. */
  private piece(word: Word): void {
    const char = this.line.charAt(this.at);
    if (char === "\\") {
      if (this.line[this.at + 1] !== "\n") word.text += this.line.charAt(this.at + 1);
      this.at += 2;
    } else if (char === "'") {
      const end = this.line.indexOf("'", this.at + 1);
      if (end < 0) throw new Error("a quote that never closes");
      word.text += this.line.slice(this.at + 1, end);
      this.at = end + 1;
    } else if (char === '"') {
      this.at++;
      while (this.line[this.at] !== '"') {
        if (this.at >= this.line.length) throw new Error("a quote that never closes");
        if (this.line[this.at] === "'") {
          word.text += "'";
          this.at++;
        } else this.piece(word);
      }
      this.at++;
    } else if (char === "`") {
      const quoted = /^`((?:[^`\\]|\\[\s\S])*)`/.exec(this.line.slice(this.at));
      if (!quoted) throw new Error("a backtick that never closes");
      word.outputs.push(new Reader((quoted[1] ?? "").replace(/\\([`\\$])/g, "$1")).script());
      this.at += quoted[0].length;
    } else if (char === "$") {
      this.expansion(word);
    } else {
      word.text += char;
      this.at++;
    }
  }

  private expansion(word: Word): void {
    const rest = this.line.slice(this.at);
    if (rest.startsWith("$((")) {
      const end = this.line.indexOf("))", this.at);
      if (end < 0) throw new Error("arithmetic that never closes");
      this.at = end + 2;
    } else if (rest.startsWith("$(")) {
      this.at += 2;
      word.outputs.push(this.script(true));
    } else if (rest.startsWith("${")) {
      const name = EXPANSION.exec(rest)?.[1];
      if (name) word.variables.push(name);
      const end = this.line.indexOf("}", this.at);
      if (end < 0) throw new Error("an expansion that never closes");
      this.at = end + 1;
    } else {
      const named = VARIABLE.exec(rest);
      if (named?.[1]) word.variables.push(named[1]);
      else word.text += "$";
      this.at += named?.[0].length ?? 1;
    }
  }

  private skipHereDocument(tag: string, tabs: boolean): void {
    while (this.at < this.line.length) {
      const newline = this.line.indexOf("\n", this.at);
      const end = newline < 0 ? this.line.length : newline;
      const text = this.line.slice(this.at, end);
      this.at = newline < 0 ? end : end + 1;
      if ((tabs ? text.replace(/^\t+/, "") : text) === tag) return;
    }
  }
}

const LEADS = new Set(["if", "then", "elif", "else", "while", "until", "do", "!", "{", "time"]);
const DECLARES = new Set(["export", "local", "declare", "typeset", "readonly"]);
const WRAPS = new Set(["sudo", "command", "builtin", "exec", "env", "nohup", "nice", "timeout"]);
const FOLLOWED = new Set(["kill", "pgrep", "ps", "xargs"]);
const READS = new Set(["read", "mapfile", "readarray"]);
const PRINTS = new Set(["echo", "printf", "print"]);
const SHELLS = new Set(["sh", "bash", "zsh", "dash"]);
const ASSIGNS = /^([A-Za-z_]\w*)(\+?)=/;
/** The options of `xargs` that take the next word. */
const XARGS_VALUE = /^-[EIJLPRSadns]$/;

function program(word: Word | undefined): string {
  return word?.text.replace(/^.*\//, "") ?? "";
}

/** The words from the program a wrapper such as `sudo -n` runs, when this reader follows it. */
function unwrapped(words: Word[]): Word[] {
  if (!WRAPS.has(program(words[0]))) return words;
  const at = words.findIndex((word) => FOLLOWED.has(program(word)));
  return at < 0 ? words : words.slice(at);
}

/**
 * Whether options hold a search to numbers the caller gave: `letters` do,
 * and `values` are the options that take the rest of their word or the next.
 * Process 1 is the parent of every program whose own has ended, so it holds
 * nothing.
 */
function heldTo(words: readonly Word[], letters: string, values: string): boolean {
  for (let i = 1; i < words.length; i++) {
    const text = words[i]?.text ?? "";
    if (/^--(?:pid|ppid|parent)\b/.test(text)) return true;
    if (!/^-[A-Za-z]/.test(text)) continue;
    for (let j = 1; j < text.length; j++) {
      const letter = text.charAt(j);
      const value = text.slice(j + 1) || words[i + 1]?.text;
      if (letters.includes(letter)) return !/^[01]$/.test(value ?? "");
      if (!values.includes(letter)) continue;
      if (j === text.length - 1) i++;
      break;
    }
  }
  return false;
}

/** Whether a `kill` with these arguments only asks or lists: signal 0, or `-l`. */
function endsNothing(words: readonly Word[]): boolean {
  return words.some(
    ({ text }, i) =>
      /^-(?:0|l|L|s0|n0)$/.test(text) || (/^-[sn]$/.test(text) && words[i + 1]?.text === "0"),
  );
}

/** Whether `xargs` hands what it reads to a `kill` on this computer. */
function xargsKills(words: readonly Word[]): boolean {
  let at = 1;
  while (words[at]?.text.startsWith("-")) at += XARGS_VALUE.test(words[at]?.text ?? "") ? 2 : 1;
  const run = unwrapped(words.slice(at));
  if (program(run[0]) === "kill") return !endsNothing(run.slice(1));
  return SHELLS.has(program(run[0])) && run.some(({ text }) => /(?:^|[\s;&|(])kill\s/.test(text));
}

class Follower {
  /** The variables that hold what a search found. */
  private readonly found = new Set<string>();
  kill: Command | undefined;

  /** Follows a script in its order; whether its output holds what a search found. */
  script(script: Script): boolean {
    return script.map((pipeline) => this.pipeline(pipeline)).includes(true);
  }

  private pipeline(pipeline: Pipeline): boolean {
    let fed = false;
    for (const command of pipeline) fed = this.command(command, fed);
    return fed;
  }

  private holds(word: Word): boolean {
    const outputs = word.outputs.map((script) => this.script(script));
    const arrays = word.arrays.flat(2).map(({ words }) => words.map((each) => this.holds(each)));
    return (
      outputs.includes(true) ||
      arrays.flat().includes(true) ||
      word.variables.some((name) => this.found.has(name))
    );
  }

  private set(name: string, holds: boolean): void {
    if (holds) this.found.add(name);
    else this.found.delete(name);
  }

  /** Follows one command, `fed` a search's output or not; whether its own output holds it. */
  private command(command: Command, fed: boolean): boolean {
    const holding = new Set(command.words.filter((word) => this.holds(word)));
    let words = command.words;
    while (words[0] && LEADS.has(words[0].text)) words = words.slice(1);
    if (words[0]?.text === "for" || words[0]?.text === "select") {
      this.set(
        words[1]?.text ?? "",
        words.slice(2).some((word) => holding.has(word)),
      );
      return false;
    }
    if (DECLARES.has(words[0]?.text ?? ""))
      words = words.slice(1).filter(({ text }) => ASSIGNS.test(text));
    for (let named = ASSIGNS.exec(words[0]?.text ?? ""); named; ) {
      const word = words[0] as Word;
      if (holding.has(word) || !named[2]) this.set(named[1] ?? "", holding.has(word));
      words = words.slice(1);
      named = ASSIGNS.exec(words[0]?.text ?? "");
    }
    words = unwrapped(words);
    const given = words.slice(1).some((word) => holding.has(word));
    const name = program(words[0]);
    if (name === "kill" && given && !endsNothing(words.slice(1))) this.kill ??= command;
    if (name === "xargs" && (fed || given) && xargsKills(words)) this.kill ??= command;
    if (READS.has(name))
      for (const { text } of words.slice(1)) if (/^\w+$/.test(text)) this.set(text, fed || given);
    if (name === "pgrep") return given || !heldTo(words, "PFg", "GUdtusc");
    if (name === "ps") return given || !heldTo(words, "pq", "oOtuUgGC");
    if (PRINTS.has(name)) return given;
    return fed;
  }
}

/** The `kill` in a shell line that takes its process numbers from a search, as written. */
export function killBySearch(line: string): string | undefined {
  if (!/\bkill\b/.test(line) || !/\b(?:pgrep|ps)\b/.test(line)) return undefined;
  const follower = new Follower();
  try {
    follower.script(new Reader(line).script());
  } catch {
    return undefined;
  }
  return follower.kill && line.slice(follower.kill.start, follower.kill.end).trim();
}

/** The line a runtime's call runs in a shell, when it runs one. */
function shellLine(action: GateAction): string | undefined {
  // i18n-exempt: the runtimes' tool names
  if (action.runtime !== "antigravity" && !["Bash", "Monitor", "bash"].includes(action.tool))
    return undefined;
  if (action.cut && !action.whole) return undefined;
  const input: unknown = JSON.parse(action.whole ?? action.input);
  if (typeof input !== "object" || input === null) return undefined;
  const { command, CommandLine } = input as Record<string, unknown>;
  const line = command ?? CommandLine;
  return typeof line === "string" ? line : undefined;
}

/** The longest part of a refused command the count keeps, in characters. */
const COUNTED_LENGTH = 500;

/**
 * Adds a refusal to the count the stand-ins keep (`count`,
 * scripts/command-guard.c), found as they find it: in the data folder above
 * the task's key file. A line that cannot be written is dropped.
 */
async function count(
  kill: string,
  cwd: string,
  shell: Pick<TaskShell, "env"> | undefined,
): Promise<void> {
  const key = shell?.env[AXI_KEY_ENV];
  if (!key) return;
  const at = new Date().toISOString().replace(/\.\d+/, "");
  const command = kill.replace(/\s+/g, " ").slice(0, COUNTED_LENGTH);
  try {
    const log = join(dirname(dirname(key)), "logs", "refused-commands.log");
    await mkdir(dirname(log), { recursive: true, mode: 0o700 });
    await appendFile(log, `${at} kill by search [${command}] in ${cwd}\n`);
  } catch {
    // The refusal stands either way.
  }
}

/**
 * Why a crewmate's call does not run, when it is a shell line with a `kill`
 * fed by a search; the refusal is counted. A session whose commands all run
 * in an environment of its own (`TaskShell.enter`) shares no processes with
 * other work, so nothing is refused there.
 */
export async function killRefusal(
  action: GateAction,
  cwd: string,
  shell: Pick<TaskShell, "env" | "enter"> | undefined,
): Promise<string | undefined> {
  if (shell?.enter) return undefined;
  const line = shellLine(action);
  const kill = line === undefined ? undefined : killBySearch(line);
  if (kill === undefined) return undefined;
  await count(kill, cwd, shell);
  // i18n-exempt: served to the crewmate's model, never shown
  return `Infinitary did not run this command, or any part of it: \`${kill}\` takes its process numbers from a pgrep or ps search, which also finds the programs other tasks and the person run on this computer. End only what your task started, by number: kill <pid> with the number you kept when you started it ($!), or kill $(pgrep -P <pid>) for that program's children. If you kept none, run the search alone, check one with ps -p <pid> -o ppid=,lstart=,command=, and kill that number in a command of its own. A heavy run ends with infinitary-load-axi cancel <id>.`;
}
