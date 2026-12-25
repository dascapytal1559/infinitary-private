import type { ListNode } from "./ListTree";

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/**
 * A folder's relative file names as list rows: files before folders, each by
 * name, and a folder that holds only one folder sharing its row. A folder's
 * id ends in "/", which no file's does.
 */
export function fileTree(names: readonly string[]): ListNode[] {
  type Folder = { files: string[]; folders: Map<string, Folder> };
  const folder = (): Folder => ({ files: [], folders: new Map() });
  const root = folder();
  for (const name of names) {
    const parts = name.split("/");
    const file = parts.pop() as string;
    let at = root;
    for (const part of parts) {
      let next = at.folders.get(part);
      if (!next) {
        next = folder();
        at.folders.set(part, next);
      }
      at = next;
    }
    at.files.push(file);
  }
  const rows = ({ files, folders }: Folder, path: string): ListNode[] => [
    ...files.sort(byName.compare).map((name) => ({ id: path + name, name })),
    ...[...folders.keys()].sort(byName.compare).map((first) => {
      let name = first;
      let inner = folders.get(first) as Folder;
      while (inner.files.length === 0 && inner.folders.size === 1) {
        const [[next, deeper]] = [...inner.folders] as [[string, Folder]];
        name = `${name}/${next}`;
        inner = deeper;
      }
      const id = `${path}${name}/`;
      return { id, name, rows: rows(inner, id) };
    }),
  ];
  return rows(root, "");
}
