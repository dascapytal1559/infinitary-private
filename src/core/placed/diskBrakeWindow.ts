import type { DiskFile } from "./diskOpenFiles";
import type { VolumeSpace } from "./diskVolumes";

export const DISK_BRAKE_FLOOR_BYTES = 10 * 1024 ** 3;
export const DISK_BRAKE_SCAN_MS = 15_000;
const DISK_BRAKE_WINDOW_MS = 2 * 60_000;
const DISK_BRAKE_HORIZON_MS = 30 * 60_000;
const DISK_BRAKE_SCAN_GAP_MS = 20_000;
/** One file's history spans a scan whose reading failed, never two in a row. */
const DISK_BRAKE_FILE_GAP_MS = 35_000;

type Point = { at: number; bytes: number; allocated: number };
/** A file the window names: not a program, since its holders may change between readings. */
export type BrakeFile = {
  device: bigint;
  inode: bigint;
  path: string;
  taskId: string;
  sizeBytes: number;
  allocatedBytes: number;
};
type FileHistory = { file: BrakeFile; points: Point[] };

export function unambiguousVolumes(volumes: readonly VolumeSpace[]): Map<bigint, VolumeSpace> {
  const found = new Map<bigint, VolumeSpace>();
  const ambiguous = new Set<bigint>();
  for (const volume of volumes) {
    const { device, mountIdentity } = volume;
    if (ambiguous.has(device)) continue;
    const previous = found.get(device);
    if (previous && previous.mountIdentity !== mountIdentity) {
      ambiguous.add(device);
      found.delete(device);
    } else found.set(device, volume);
  }
  return found;
}

/** Evidence is continuous only while the mount, inode and the one task owning every writer stay the same. */
export class DiskBrakeWindow {
  private readonly histories = new Map<string, FileHistory>();
  private previous = new Map<bigint, VolumeSpace>();
  /** Volumes the last scan's reading left out. One left out twice in a row is forgotten. */
  private unread = new Set<bigint>();
  /** When each volume in a fall last read lower. */
  private readonly fell = new Map<bigint, number>();
  private at = -Infinity;

  constructor(private readonly floorBytes = DISK_BRAKE_FLOOR_BYTES) {}

  resetFile(device: bigint, inode: bigint): void {
    this.histories.delete(`${device}:${inode}`);
  }

  resetVolume(device: bigint): void {
    this.previous.delete(device);
    for (const [key, { file }] of this.histories)
      if (file.device === device) this.histories.delete(key);
  }

  /**
   * The volumes in a fall. A reading equal to the last one stays in it for up to the window: APFS
   * hands a growing file space in 16 MiB steps, so a slow writer's free space holds between them.
   */
  falling(at: number, volumes: readonly VolumeSpace[]): Map<bigint, VolumeSpace> {
    const fresh = unambiguousVolumes(volumes);
    if (at <= this.at || at - this.at > DISK_BRAKE_SCAN_GAP_MS) {
      this.previous.clear();
      this.histories.clear();
    }
    const falling = new Map<bigint, VolumeSpace>();
    for (const [device, volume] of fresh) {
      const old = this.previous.get(device);
      const lastLow =
        old?.mountIdentity === volume.mountIdentity && old.freeBytes < this.floorBytes
          ? old.freeBytes
          : -Infinity;
      if (volume.freeBytes < lastLow) this.fell.set(device, at);
      else if (
        volume.freeBytes > lastLow ||
        at - (this.fell.get(device) ?? -Infinity) > DISK_BRAKE_WINDOW_MS
      ) {
        this.fell.delete(device);
        for (const [key, history] of this.histories)
          if (history.file.device === device) this.histories.delete(key);
        continue;
      }
      falling.set(device, volume);
    }
    // Two mounts naming one device is an answer, not a lost reading, so it keeps nothing.
    const answered = new Set(volumes.map(({ device }) => device));
    const unread = new Set<bigint>();
    for (const [device, volume] of this.previous)
      if (!answered.has(device) && !this.unread.has(device)) {
        fresh.set(device, volume);
        unread.add(device);
      }
    this.unread = unread;
    this.previous = fresh;
    this.at = at;
    return falling;
  }

  /** `owners` names the live task of each program a task owns; any other program is no task's. */
  observe(
    at: number,
    falling: ReadonlyMap<bigint, VolumeSpace>,
    files: readonly DiskFile[],
    owners: ReadonlyMap<number, string>,
  ): BrakeFile[] {
    const held = new Map<string, DiskFile[]>();
    for (const file of files) {
      if (!falling.has(file.device)) continue;
      const key = `${file.device}:${file.inode}`;
      held.set(key, [...(held.get(key) ?? []), file]);
    }
    for (const [key, { file }] of this.histories)
      if (!held.has(key) && !this.unread.has(file.device)) this.histories.delete(key);
    const candidates: BrakeFile[] = [];
    for (const [key, holders] of held) {
      const writers = holders.filter(({ write }) => write);
      const tasks = new Set(writers.map(({ pid }) => owners.get(pid)));
      const [taskId] = tasks;
      const volume = falling.get(holders[0]?.device ?? -1n);
      let measured: DiskFile | undefined;
      for (const writer of writers)
        if (
          writer.allocatedBytes !== undefined &&
          (measured?.allocatedBytes === undefined ||
            measured.allocatedBytes < writer.allocatedBytes)
        )
          measured = writer;
      const allocated = measured?.allocatedBytes;
      if (!measured || allocated === undefined || tasks.size !== 1 || !taskId || !volume) {
        this.histories.delete(key);
        continue;
      }
      const sizeBytes = Math.max(...holders.map((holder) => holder.sizeBytes));
      const file: BrakeFile = {
        device: measured.device,
        inode: measured.inode,
        path: measured.path,
        taskId,
        sizeBytes,
        allocatedBytes: allocated,
      };
      const previous = this.histories.get(key);
      const last = previous?.points.at(-1);
      const points =
        previous?.file.taskId === taskId &&
        last &&
        at > last.at &&
        at - last.at <= DISK_BRAKE_FILE_GAP_MS &&
        sizeBytes > last.bytes
          ? previous.points
          : [];
      points.push({ at, bytes: sizeBytes, allocated });
      const cutoff = at - DISK_BRAKE_WINDOW_MS;
      while ((points[1]?.at ?? Infinity) <= cutoff) points.shift();
      this.histories.set(key, { file, points });
      const [first, next] = points;
      if (!first || !next || first.at > cutoff || this.fell.get(measured.device) !== at) continue;
      const fraction = (cutoff - first.at) / (next.at - first.at);
      const atCutoff = first.allocated + (next.allocated - first.allocated) * fraction;
      if ((allocated - atCutoff) * DISK_BRAKE_HORIZON_MS >= volume.freeBytes * DISK_BRAKE_WINDOW_MS)
        candidates.push(file);
    }
    return candidates;
  }
}
