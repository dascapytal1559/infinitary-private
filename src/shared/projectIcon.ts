/**
 * A project's icon (docs/crew-orbits.md, "Project suns"), and a project
 * group's: the pictures it can be chosen from, and the square PNG it is kept as.
 */
export const PROJECT_ICON_PX = 256;

/** The largest picture an icon is chosen from, bytes. */
export const PROJECT_ICON_MAX_BYTES = 5 * 1024 * 1024;

export const PROJECT_ICON_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/svg+xml",
] as const;
export type ProjectIconType = (typeof PROJECT_ICON_TYPES)[number];

/** The picture type a file holds, by its bytes and never its name; null for any other. */
export function projectIconTypeOf(bytes: Uint8Array): ProjectIconType | null {
  const starts = (at: number, ...values: number[]) =>
    values.every((value, index) => bytes[at + index] === value);
  if (starts(0, 0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (starts(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(0, 0x52, 0x49, 0x46, 0x46) && starts(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  const head = new TextDecoder().decode(bytes.subarray(0, 4096)).trimStart();
  return head.startsWith("<") && head.includes("<svg") ? "image/svg+xml" : null;
}

const GROUP_ICON = "group:";

/**
 * What a group's icon is kept and set under, beside the projects' own ids. A
 * project id is eight hex characters, so no project's icon answers to it.
 */
export function groupIconKey(groupId: string): string {
  return `${GROUP_ICON}${groupId}`;
}

/** The group an icon's key names, or undefined for a project's. */
export function iconGroupId(key: string): string | undefined {
  return key.startsWith(GROUP_ICON) ? key.slice(GROUP_ICON.length) : undefined;
}

/** The letters a group without an icon shows on its tile: its first two words' first letters. */
export function groupInitials(name: string): string {
  const words = name.trim().split(/\s+/u).slice(0, 2);
  return words.map(projectInitial).join("");
}

/** The letter a project without an icon shows on its tile. */
export function projectInitial(name: string): string {
  return (Array.from(name.trim())[0] ?? "?").toLocaleUpperCase();
}
