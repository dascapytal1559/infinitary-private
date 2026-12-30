import { join, resolve } from "node:path";
import { expect, it } from "vitest";
import type { DiskFolder } from "./diskFolders";
import { openFileGrowth, ownedDiskFiles } from "./diskGrowth";
import type { DiskFile } from "./diskOpenFiles";
import type { ProcessReading } from "./processResources";

it("names a command's growing output, never the Antigravity conversation growing beside it", () => {
  // INF-1464: low disk warnings named a crewmate's own conversation and had it asked to empty the
  // file. One such warning read this conversation's database at 5,505,024 bytes, growing 738,067
  // bytes a minute; its earlier size and the time between scans are worked back from those two.
  const taskId = "cb46f4c5";
  const root = resolve("/work/tasks", taskId);
  const folder: DiskFolder = { taskId, root: "task", path: root, device: 16777234n, inode: 2n };
  const agy: ProcessReading = {
    pid: 40339,
    parent: 1,
    group: 40339,
    started: "Sun Dec 27 20:12:09 2026",
    residentBytes: 0,
  };
  const conversation = "80b1d045-f290-4099-aae0-b6902a2c32ae";
  const program = "sessions/antigravity/antigravity-cli";
  const output = `${program}/brain/${conversation}/.system_generated/tasks/task-743.log`;
  const frame = (at: number, sizes: Record<string, number>) => {
    const files = Object.entries(sizes).map(
      ([path, sizeBytes], index): DiskFile => ({
        pid: agy.pid,
        program: "agy",
        path: join(root, path),
        device: folder.device,
        inode: BigInt(index + 10),
        sizeBytes,
        read: true,
        write: true,
      }),
    );
    return {
      at,
      processes: [agy],
      entries: ownedDiskFiles(files, [agy], new Map([[agy.pid, taskId]]), [folder]),
    };
  };
  const before = frame(0, {
    [`${program}/conversations/${conversation}.db`]: 5_136_384,
    [`${program}/conversations/${conversation}.db-wal`]: 4_152_992,
    [`${program}/conversation_summaries.db`]: 45_056,
    [output]: 1_000_000,
  });
  const after = frame(29_968, {
    [`${program}/conversations/${conversation}.db`]: 5_505_024,
    [`${program}/conversations/${conversation}.db-wal`]: 4_202_432,
    [`${program}/conversation_summaries.db`]: 49_152,
    [output]: 500_466_667,
  });
  expect(openFileGrowth(before, after).map(({ growth }) => growth)).toEqual([
    expect.objectContaining({ kind: "task-file", taskId, root: "task", path: output }),
  ]);
});
