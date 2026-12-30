import { cpSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { unpackConversations } from "../scripts/unpack-conversations.ts";
import { packSession } from "./helpers/packedSession";
import { scratchDir } from "./helpers/scratchDirs";

/**
 * Review of INF-1547: a version of the app that reads only plain conversations
 * is given every one back, by a way that is itself checked.
 */
const RECORDED = fileURLToPath(new URL("./fixtures/replay/sep14/crewmates", import.meta.url));

it("writes every task's compressed conversations back word for word, and names one it cannot", () => {
  const userData = scratchDir("unpack-conversations-");
  const crewmates = join(userData, "crewmates");
  cpSync(RECORDED, crewmates, { recursive: true });
  const files = readdirSync(crewmates, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".jsonl"))
    .sort();
  expect(files.length).toBeGreaterThan(2);
  for (const name of files) packSession(join(crewmates, name));
  const damaged = join(crewmates, files[0] ?? "");
  const kept = readFileSync(`${damaged}.zst`);
  writeFileSync(`${damaged}.zst`, kept.subarray(0, 40));

  expect(unpackConversations(userData)).toEqual({
    restored: files.length - 1,
    failed: [damaged],
  });
  writeFileSync(`${damaged}.zst`, kept);
  expect(unpackConversations(userData)).toEqual({ restored: 1, failed: [] });

  const written = readdirSync(crewmates, { recursive: true, encoding: "utf8" });
  expect(written.filter((name) => name.includes(".jsonl")).sort()).toEqual(files);
  for (const name of files)
    expect(readFileSync(join(crewmates, name), "utf8")).toBe(
      readFileSync(join(RECORDED, name), "utf8"),
    );
});

it("writes nothing back through a link in a task's folder or in place of one, and names each", () => {
  const userData = scratchDir("unpack-linked-");
  const crewmates = join(userData, "crewmates");
  const elsewhere = join(scratchDir("unpack-elsewhere-"), "task");
  cpSync(RECORDED, elsewhere, { recursive: true });
  const [task = ""] = readdirSync(elsewhere);
  const sessions = join(elsewhere, task, "sessions");
  for (const name of readdirSync(sessions)) packSession(join(sessions, name));
  const packed = readdirSync(sessions).sort();
  mkdirSync(join(crewmates, "own"), { recursive: true });
  symlinkSync(sessions, join(crewmates, "own", "sessions"));
  symlinkSync(join(elsewhere, task), join(crewmates, "whole"));

  const { restored, failed } = unpackConversations(userData);

  expect(restored).toBe(0);
  const named = (folder: string) =>
    packed.map((name) => join(crewmates, folder, "sessions", name.replace(/\.zst$/, "")));
  expect(failed.sort()).toEqual([...named("own"), ...named("whole")]);
  expect(readdirSync(sessions).sort()).toEqual(packed);
});
