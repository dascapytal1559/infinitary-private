import { expect, it } from "vitest";
import { installed } from "./helpers/chromeEngineSite";

// A test's Chrome crashed on the Mac its owner was using and put a crash window on their screen, so a test opens the
// installed Chrome only on GitHub's Macs, or where a task asked for it by name.
const MAC_CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const GITHUB_MAC = { GITHUB_ACTIONS: "true", RUNNER_ENVIRONMENT: "github-hosted" };
const found = (platform: NodeJS.Platform, env: NodeJS.ProcessEnv) =>
  installed("chrome", platform, env, () => true);

it.each([
  ["a person's Mac", {}],
  ["a Mac of our own serving GitHub's jobs", { ...GITHUB_MAC, RUNNER_ENVIRONMENT: "self-hosted" }],
])("gives a test no installed Chrome on %s", (_where, env) => {
  expect(found("darwin", env)).toBeUndefined();
});

it.each([
  ["GitHub's own Mac", GITHUB_MAC],
  ["a Mac where a task asked for it", { INFINITARY_TEST_INSTALLED_BROWSER: "1" }],
])("gives a test the installed Chrome on %s", (_where, env) => {
  expect(found("darwin", env)).toBe(MAC_CHROME);
});

it("gives a test the installed Chrome on Linux, where it draws to no screen", () => {
  expect(found("linux", {})).toBe("/opt/google/chrome/chrome");
});
