import type { HomeRead } from "../browserFreshHome";
import seedPersonas, { asked as personaReads } from "./settings-runbook-files";

/** The Persona registry, and one built-in's files to unfold in its place. */
export const asked: HomeRead[] = [
  ...personaReads,
  ["inf:runbooks:files", [{ kind: "builtin", id: "sequences" }]],
  ["inf:settings:runbooks:about", ["sequences"]],
  ["inf:settings:runbooks:about", ["testing"]],
  ["inf:runbooks:read", [{ kind: "builtin", id: "personas" }, "guide.md", 0]],
  ["inf:runbooks:read", [{ kind: "builtin", id: "personas" }, "runbook.json", 0]],
  ["inf:runbooks:read", [{ kind: "builtin", id: "personas" }, "skills/persona/SKILL.md", 0]],
  [
    "inf:runbooks:read",
    [{ kind: "builtin", id: "personas" }, "skills/persona/personas/TEMPLATE.md", 0],
  ],
];

export default seedPersonas;
