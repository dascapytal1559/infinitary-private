import { cpSync } from "node:fs";
import { join } from "node:path";
import { appPathsFor } from "../../../src/core/paths";
import type { HomeRead } from "../browserFreshHome";

/** The Persona registry runbook's shape (tests/fixtures/persona-runbook/README.md). */
export const PERSONA_RUNBOOK = "tests/fixtures/persona-runbook/personas";
const personas = { kind: "builtin", id: "personas" };

/** What its open entry reads: what its folder says, its files, and the two personas the test opens. */
export const asked: HomeRead[] = [
  ["inf:settings:runbooks:about", ["personas"]],
  ["inf:runbooks:files", [personas]],
  ["inf:runbooks:read", [personas, "skills/persona/personas/kun.md", 0]],
  ["inf:runbooks:read", [personas, "skills/persona/personas/jane-street-vp.md", 0]],
];

/** The captain's own Persona registry, under Yours in Settings → Runbooks. */
export default function seed(userDataDir: string): void {
  cpSync(
    PERSONA_RUNBOOK,
    join(appPathsFor(userDataDir).personalWorkspaceDir, "runbooks", "personas"),
    { recursive: true },
  );
}
