import {
  chmodSync,
  cpSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { unpackConversations } from "../scripts/unpack-conversations.ts";
import { markCompressed, marksCompressed } from "../src/core/storage/savedDataCompatibility.ts";
import { packSession } from "./helpers/packedSession";
import { scratchDir } from "./helpers/scratchDirs";

/**
 * A version of the app that reads only plain conversations is given every one
 * back, by a way that is itself checked, and opens the record only then: the
 * captain's answer in this change's review.
 */
const RECORDED = fileURLToPath(new URL("./fixtures/replay/sep14/crewmates", import.meta.url));

it("writes every task's compressed conversations back word for word, names one it cannot, and lets older versions in only after the last", () => {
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
  markCompressed(userData, true);

  expect(unpackConversations(userData)).toEqual({
    restored: files.length - 1,
    failed: [damaged],
  });
  expect(marksCompressed(userData)).toBe(true);
  writeFileSync(`${damaged}.zst`, kept);
  expect(unpackConversations(userData)).toEqual({ restored: 1, failed: [] });
  // Every build from before the compressed form opens exactly this marker.
  expect(JSON.parse(readFileSync(join(userData, "saved-data-format.json"), "utf8"))).toEqual({
    schemaVersion: 1,
    revision: 1,
  });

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

it("names a compressed file that is itself a link, and leaves the file it leads to as it is", () => {
  const userData = scratchDir("unpack-linked-file-");
  const elsewhere = scratchDir("unpack-elsewhere-");
  cpSync(RECORDED, elsewhere, { recursive: true });
  const [recorded = ""] = readdirSync(elsewhere, { recursive: true, encoding: "utf8" }).filter(
    (name) => name.endsWith(".jsonl"),
  );
  const target = packSession(join(elsewhere, recorded));
  const bytes = readFileSync(target);
  const sessions = join(userData, "crewmates", "own", "sessions");
  mkdirSync(sessions, { recursive: true });
  symlinkSync(target, join(sessions, "linked.jsonl.zst"));

  expect(unpackConversations(userData)).toEqual({
    restored: 0,
    failed: [join(sessions, "linked.jsonl")],
  });
  expect(readdirSync(sessions)).toEqual(["linked.jsonl.zst"]);
  expect(readFileSync(target).equals(bytes)).toBe(true);
});

it("never answers that all went well for a folder it cannot look in", () => {
  const userData = scratchDir("unpack-shut-");
  const crewmates = join(userData, "crewmates");
  // A data folder from before its first task has nothing to write back.
  expect(unpackConversations(userData)).toEqual({ restored: 0, failed: [] });
  cpSync(RECORDED, crewmates, { recursive: true });
  // The Finder leaves one in any folder it shows.
  writeFileSync(join(crewmates, ".DS_Store"), "");
  markCompressed(userData, true);
  const [first = ""] = readdirSync(crewmates).filter((name) => name !== ".DS_Store");
  const sessions = join(crewmates, first, "sessions");
  const shut = (folder: string, look: () => void) => {
    chmodSync(folder, 0o000);
    try {
      look();
    } finally {
      chmodSync(folder, 0o700);
    }
  };
  for (const folder of [userData, crewmates])
    shut(folder, () => expect(() => unpackConversations(userData)).toThrow("EACCES"));
  shut(sessions, () =>
    expect(unpackConversations(userData)).toEqual({ restored: 0, failed: [sessions] }),
  );
  expect(marksCompressed(userData)).toBe(true);
  expect(() => unpackConversations(join(userData, "mistyped"))).toThrow("ENOENT");
});
