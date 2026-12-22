# Projects group by the owner in their address

`app_change` loses its `project-group` line, and `project-icon` takes only `projectId` again.
Projects now group by the owner their first repository's address names: nobody makes, changes, nests or deletes a group, and a group has no icon of its own.
It comes from the design pass's review of organization groups, which kept the owner's group and its directions and dropped groups made by hand, nesting, group icons and the Groups page.
Both lines are read through `app_state`, so the fixed context shrinks by the removed line and nothing is added.

What the first mate is now told:

- The `direction` line's scope names an organization's `org:` scope, as the board's project names it, such as `org:github.com/acme-labs`, in place of a project group's scope, and its confirm and `from` rules name an organization where they named a group. Home: the `direction` line (`src/shared/actions.ts`).
- `update_task`'s `override` and the correction tool's `reach` keep their words: "a group it is in" and "a project group's scope" now name the owner's group, the only kind left.

## Served sentences removed or altered

From `node scripts/served-sentences.ts`, for the first mate and the crewmate: none.
`served-sentences.ts` does not list the `app_change` lines, since they are not in its instruction sets.
