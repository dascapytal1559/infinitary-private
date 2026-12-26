import { cpSync } from "node:fs";
import { join } from "node:path";
import { appPathsFor } from "../../../src/core/paths";
import type { HomeRead } from "../browserFreshHome";

/** The Persona registry runbook's shape (tests/fixtures/persona-runbook/README.md). */
export const PERSONA_RUNBOOK = "tests/fixtures/persona-runbook/personas";
/** A picture the runbook carries beside its guide: the app's own 128 px icon. */
const PICTURE = { from: "packaging/build/linux-icons/128x128.png", name: "icon.png" };
const personas = { kind: "builtin", id: "personas" };

/** What its open entry reads: what its folder says, its files, and the files the test opens. */
export const asked: HomeRead[] = [
  ["inf:settings:runbooks:about", ["personas"]],
  ["inf:runbooks:files", [personas]],
  ["inf:runbooks:read", [personas, "skills/persona/personas/kun.md", 0]],
  ["inf:runbooks:read", [personas, "skills/persona/personas/jane-street-vp.md", 0]],
  ["inf:runbooks:read", [personas, "runbook.json", 0]],
  ["inf:runbooks:read", [personas, PICTURE.name, 0]],
  // The personal folder, which a window on another computer lists and reads.
  ["inf:runbooks:files", [{ kind: "personal" }]],
  ["inf:runbooks:read", [{ kind: "personal" }, "personas/guide.md", 0]],
];

/** The captain's own Persona registry, under Yours in Settings → Runbooks. */
export default function seed(userDataDir: string): void {
  const folder = join(appPathsFor(userDataDir).personalWorkspaceDir, "runbooks", "personas");
  cpSync(PERSONA_RUNBOOK, folder, { recursive: true });
  cpSync(PICTURE.from, join(folder, PICTURE.name));
}
