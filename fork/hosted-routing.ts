/**
 * Reads which machine label each job of a workflow can run on, given the repository's variables, and fails when a job can
 * land on anything but GitHub's own `ubuntu-24.04` or `macos-15`.
 *
 * Upstream's workflows pick a job's machine from repository variables (`LINUX_RUNNER`, `LINUX_QUEUES`, `MAC_RUNNER`,
 * `MAC_QUEUES`) and from runner-name inputs, falling back to the two hosted labels. The fork's `MAC_QUEUES` names the
 * pools its own Macs serve through runner-up, for `phone.yml` alone; a key of it that `verify.yml` or
 * `source-journeys.yml` also reads would send a job there. This evaluates each `runs-on` expression the way GitHub does,
 * over every value its inputs and matrix can take, so the answer holds for a request, a batch and the sweep alike.
 *
 *   node fork/hosted-routing.ts '<repository variables as JSON>' <workflow file>...
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const HOSTED_LABELS = ["ubuntu-24.04", "macos-15"] as const;

type Value = string | number | boolean | null | Value[] | { [key: string]: Value };

const truthy = (value: Value | undefined) =>
  !(value === undefined || value === null || value === "" || value === false || value === 0);

function tokenize(source: string): string[] {
  const tokens: string[] = [];
  const pattern = /\s*('(?:[^']|'')*'|\|\||&&|==|!=|[()!,]|[A-Za-z0-9_.-]+)/gy;
  let at = 0;
  while (source.slice(at).trim() !== "") {
    pattern.lastIndex = at;
    const match = pattern.exec(source);
    if (!match) throw new Error(`Cannot read "${source.slice(at)}" in a runs-on expression`);
    tokens.push(match[1]!);
    at = pattern.lastIndex;
  }
  return tokens;
}

type Context = Record<string, Record<string, Value | undefined>>;

function evaluate(source: string, context: Context): Value {
  const tokens = tokenize(source);
  let at = 0;
  const peek = () => tokens[at];
  const take = () => tokens[at++];

  const parseOr = (): Value => {
    let left = parseAnd();
    while (peek() === "||") {
      take();
      const right = parseAnd();
      left = truthy(left) ? left : right;
    }
    return left;
  };
  const parseAnd = (): Value => {
    let left = parseEquals();
    while (peek() === "&&") {
      take();
      const right = parseEquals();
      left = truthy(left) ? right : left;
    }
    return left;
  };
  const parseEquals = (): Value => {
    let left = parseUnary();
    while (peek() === "==" || peek() === "!=") {
      const operator = take();
      const right = parseUnary();
      const same = String(left ?? "").toLowerCase() === String(right ?? "").toLowerCase();
      left = operator === "==" ? same : !same;
    }
    return left;
  };
  const parseUnary = (): Value => {
    if (peek() === "!") {
      take();
      return !truthy(parseUnary());
    }
    return parsePostfix();
  };
  const parsePostfix = (): Value => {
    let value = parsePrimary();
    while (peek()?.startsWith(".")) {
      const key = take()!.slice(1);
      value = (value && typeof value === "object" && !Array.isArray(value) ? value[key] : undefined) ?? null;
    }
    return value;
  };
  const parsePrimary = (): Value => {
    const token = take();
    if (token === undefined) throw new Error(`The runs-on expression "${source}" ends early`);
    if (token === "(") {
      const inner = parseOr();
      if (take() !== ")") throw new Error(`Unclosed ( in "${source}"`);
      return inner;
    }
    if (token.startsWith("'")) return token.slice(1, -1).replaceAll("''", "'");
    if (token === "true") return true;
    if (token === "false") return false;
    if (token === "null") return null;
    if (/^\d+$/.test(token)) return Number(token);
    if (peek() === "(") {
      take();
      const args: Value[] = [];
      while (peek() !== ")") {
        args.push(parseOr());
        if (peek() === ",") take();
      }
      take();
      if (token === "fromJSON") return JSON.parse(String(args[0])) as Value;
      if (token === "startsWith") return String(args[0] ?? "").toLowerCase().startsWith(String(args[1] ?? "").toLowerCase());
      throw new Error(`The runs-on function ${token}() is not known to the routing check`);
    }
    const [scope, name, ...rest] = token.split(".");
    const found = context[scope!];
    if (!found) throw new Error(`The runs-on context ${scope} is not known to the routing check`);
    let value: Value | undefined = found[name!];
    for (const key of rest) {
      value = value && typeof value === "object" && !Array.isArray(value) ? value[key] : undefined;
    }
    return value ?? null;
  };

  const result = parseOr();
  if (at !== tokens.length) throw new Error(`Cannot read "${tokens.slice(at).join(" ")}" in "${source}"`);
  return result;
}

interface Job {
  id: string;
  runsOn: string;
  matrix: Record<string, Value[]>;
}

/** Each job's runs-on expression and the values its matrix can give, read from the workflow's text. */
export function readJobs(workflow: string): Job[] {
  const jobs: Job[] = [];
  const lines = workflow.split("\n");
  const start = lines.findIndex((line) => line === "jobs:");
  if (start < 0) return jobs;
  let current: { id: string; lines: string[] } | undefined;
  const blocks: { id: string; lines: string[] }[] = [];
  for (const line of lines.slice(start + 1)) {
    const header = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line);
    if (header) {
      current = { id: header[1]!, lines: [] };
      blocks.push(current);
    } else if (current && !/^\s*#/.test(line)) {
      current.lines.push(line);
    }
  }
  for (const block of blocks) {
    const runs = block.lines.find((line) => /^ {4}runs-on:/.test(line));
    if (!runs) continue;
    const runsOn = runs.replace(/^ {4}runs-on:\s*/, "").trim();
    const matrix: Record<string, Value[]> = {};
    const add = (key: string, value: Value) => (matrix[key] ??= []).push(value);
    for (const line of block.lines.filter((text) => /^ {8}[a-z]+:/.test(text) || /"lane"/.test(text))) {
      for (const [, key, raw] of line.matchAll(/"([A-Za-z]+)"\s*:\s*("[^"]*"|true|false|\d+)/g)) {
        add(key!, JSON.parse(raw!) as Value);
      }
      const lane = /^ {8}lane:\s*(.*)$/.exec(line);
      if (lane) for (const [, name] of lane[1]!.matchAll(/"([a-z0-9-]+)"/g)) add("lane", name!);
    }
    jobs.push({ id: block.id, runsOn, matrix });
  }
  return jobs;
}

/** Every label a job's `runs-on` can resolve to, with the variables as given and no runner-name input supplied. */
export function labelsOf(job: Job, variables: Record<string, string>): string[] {
  const expression = /^\$\{\{(.*)\}\}$/.exec(job.runsOn);
  if (!expression) return [job.runsOn];
  const source = expression[1]!;
  const inputNames = [...new Set([...source.matchAll(/inputs\.([A-Za-z0-9_-]+)/g)].map((match) => match[1]!))];
  const matrixNames = [...new Set([...source.matchAll(/matrix\.([A-Za-z0-9_-]+)/g)].map((match) => match[1]!))];
  // A runner-name input holds a label somebody typed into a request; the fork's requests leave them out.
  const flags = inputNames.filter((name) => !/runner/.test(name));
  const labels = new Set<string>();
  const total = 2 ** flags.length;
  const choices = matrixNames.map((name) => [null, ...new Set(job.matrix[name] ?? [])] as Value[]);
  const combos = choices.reduce<Value[][]>((so, options) => so.flatMap((prefix) => options.map((option) => [...prefix, option])), [[]]);
  for (let bits = 0; bits < total; bits++) {
    const inputs: Record<string, Value> = {};
    for (const name of inputNames) inputs[name] = "";
    flags.forEach((name, index) => (inputs[name] = Boolean(bits & (1 << index))));
    for (const combo of combos) {
      const matrix: Record<string, Value> = {};
      matrixNames.forEach((name, index) => (matrix[name] = combo[index]!));
      const result = evaluate(source, { inputs, vars: variables, matrix, github: {} });
      labels.add(String(result));
    }
  }
  return [...labels].sort();
}

/** The jobs whose labels leave the hosted pair, each with the labels it can reach. */
export function offHosted(workflow: string, variables: Record<string, string>): { job: string; labels: string[] }[] {
  return readJobs(workflow)
    .map((job) => ({ job: job.id, labels: labelsOf(job, variables).filter((label) => !(HOSTED_LABELS as readonly string[]).includes(label)) }))
    .filter(({ labels }) => labels.length > 0);
}

function main(): void {
  const [variables, ...files] = process.argv.slice(2);
  if (!variables || files.length === 0) {
    throw new Error("Give the repository variables as JSON, then each workflow file to read");
  }
  const parsed = JSON.parse(variables) as Record<string, string>;
  let failed = false;
  for (const file of files) {
    const jobs = readJobs(readFileSync(resolve(file), "utf8"));
    const off = offHosted(readFileSync(resolve(file), "utf8"), parsed);
    console.log(`${file}: ${jobs.length} jobs, ${off.length} off ${HOSTED_LABELS.join(" and ")}`);
    for (const { job, labels } of off) console.log(`  ${job} can run on ${labels.join(", ")}`);
    failed ||= off.length > 0;
  }
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
