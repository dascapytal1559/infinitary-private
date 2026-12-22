/**
 * The command in a crewmate's shell (docs/axi-commands.md, "The stops command").
 * It stands apart from `leftoverPrograms.ts`, whose extensionless imports Node
 * cannot load, so `scripts/test-phone.ts`, which Node runs directly, can name it
 * through `scripts/phone-task-stops.ts`.
 */
export const STOPS_COMMAND = "infinitary-stops-axi";
