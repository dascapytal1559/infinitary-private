import type { IntegrationPlacesView } from "@shared/integrations";
import { scopeOrganization } from "@shared/projectOrganizations";
import { EVERYWHERE_SCOPE, PRIVATE_SCOPE } from "../knowledge/access";
import type { StandingDirections } from "../knowledge/directions";

/**
 * Where directions heard from the captain can let a crewmate's outside write
 * go when it names one (INF-8232 part 3, Settings -> Integrations): each
 * project or organization with such directions, by name, then Everywhere,
 * with how many.
 * The same directions a crewmate is served as already allowed
 * (`keptYeses`): the captain's own, heard, and not First mate only.
 */
export function directionYeses(
  directions: Pick<StandingDirections, "standing">,
  projectName: (repoId: string) => string | undefined,
): NonNullable<IntegrationPlacesView["directions"]> {
  const counts = new Map<string, number>();
  const organizations = new Map<string, string>();
  for (const row of directions.standing({ kind: "firstmate", origin: "agent", canCreate: false })) {
    if (row.origin !== "captain-turn" || !row.heard || row.scope === PRIVATE_SCOPE) continue;
    counts.set(row.scope, (counts.get(row.scope) ?? 0) + 1);
    // An organization no project belongs to now is named by its scope, and left out as a removed project is.
    if (scopeOrganization(row.scope) !== undefined && row.scopeName !== row.scope)
      organizations.set(row.scope, row.scopeName);
  }
  const everywhere = counts.get(EVERYWHERE_SCOPE);
  const projects = [...counts]
    .filter(([scope]) => scope !== EVERYWHERE_SCOPE)
    .flatMap(([scope, count]) => {
      const name =
        scopeOrganization(scope) !== undefined ? organizations.get(scope) : projectName(scope);
      return name === undefined ? [] : [{ scope, name, count }];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  return [
    ...projects,
    ...(everywhere ? [{ scope: EVERYWHERE_SCOPE, name: "", count: everywhere }] : []),
  ];
}
