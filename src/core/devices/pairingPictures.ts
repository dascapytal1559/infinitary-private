import { OWN_COMPUTER } from "./pairingNames";
import {
  PICTURES_FILE,
  type PicturesFile,
  picturesFileSchema,
  readSaved,
  type SavedPicture,
} from "./pairingRecords";

/**
 * The picture chosen for a computer, which stands in the middle of its crew
 * (docs/crew-orbits.md, "A computer's picture"), kept in `pictures.json`
 * beside the list. `DevicePairing` owns this and is still the one writer of
 * the devices folder: it hands its own write in, as it does for
 * `PairingHours`, and the picture crosses a move as a computer's hours do.
 */

const EMPTY: PicturesFile = { version: 1, devices: {} };

export class PairingPictures {
  private file: PicturesFile = EMPTY;
  /** It could not be read this run: it is never written over, and every computer keeps the box. */
  private unreadable = false;

  constructor(
    dir: string,
    private readonly writeFile: (file: string, value: unknown) => void,
    onProblem: (text: string) => void,
  ) {
    try {
      this.file = readSaved(dir, PICTURES_FILE, picturesFileSchema) ?? EMPTY;
    } catch {
      this.unreadable = true;
      onProblem(
        // i18n-exempt: a line in the app's log, never shown
        "The pictures saved for your computers cannot be read; none is shown until the file is moved away.",
      );
    }
  }

  /** The content hash a computer's view carries; undefined while it has no picture. */
  hashOf(deviceId: string): string | undefined {
    return this.file.devices[deviceId]?.hash;
  }

  read(hash: string): { png: string } | null {
    const found = Object.values(this.file.devices).find((picture) => picture.hash === hash);
    return found ? { png: found.png } : null;
  }

  set(deviceId: string, picture: SavedPicture | null): void {
    if (this.unreadable)
      throw new Error(
        "The pictures saved for your computers cannot be read, so none can be changed until the file is moved away.",
      );
    const devices = { ...this.file.devices };
    if (picture) devices[deviceId] = picture;
    else delete devices[deviceId];
    this.save({ ...this.file, devices });
  }

  /** A removed device's picture goes with it. */
  forget(deviceId: string): void {
    if (this.unreadable || this.file.devices[deviceId] === undefined) return;
    this.set(deviceId, null);
  }

  /**
   * Before the record crosses in a move: the new home's entry's picture is
   * kept as its own, and the old home's own goes to the entry it keeps. The
   * new home's entry stays, as hours keep theirs (`hoursHandedOver`).
   */
  handOver(destinationId: string, movedId: string): void {
    if (this.unreadable) return;
    const devices = { ...this.file.devices };
    delete devices[movedId];
    if (this.file.own) devices[movedId] = this.file.own;
    const own = this.file.devices[destinationId];
    this.save({ version: 1, devices, ...(own ? { own } : {}) });
  }

  /** A move that did not finish: the home's own picture comes back from the entry it took back. */
  takeBack(movedId: string): void {
    if (this.unreadable) return;
    const { [movedId]: own, ...devices } = this.file.devices;
    this.save({ version: 1, devices, ...(own ? { own } : {}) });
  }

  private save(next: PicturesFile): void {
    this.writeFile(PICTURES_FILE, next);
    this.file = next;
  }
}

/** Why the first mate's own computer takes no picture. */
export function refuseOwnComputer(deviceId: string): void {
  if (deviceId === OWN_COMPUTER)
    throw new Error(
      "The first mate stands in the middle of its own computer's crew, so that computer shows no picture.",
    );
}
