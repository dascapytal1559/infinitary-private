import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { delimiter, join } from "node:path";
import { expect, it } from "vitest";
import { PHONE_BUILD_ARCHIVE, PHONE_BUILD_MANIFEST } from "../scripts/phone-build";
import { loadYamlFile } from "./helpers/releaseWorkflows";
import { scratchDir } from "./helpers/scratchDirs";

/**
 * INF-1630: "each local build leaves about 1.7 GB behind", "remove the scratch folder when the build ends, whether it
 * passes or fails" and "Keep the logs a failed build needs."
 * Fixture: the real script in a project of its own, on any system, with stand-ins for Apple's three programs. Its
 * `xcodebuild` writes an Xcode 26.4 test plan and an app into the folder it is given, as a build does, and `otool`
 * answers a real Release build's load commands.
 * Failure: a build that passes, fails or is stopped and leaves its scratch folder, or takes the shared build or the
 * build's log with it, fails here.
 */
const REPO = join(import.meta.dirname, "..");
const FIXTURES = join(import.meta.dirname, "fixtures");
const PLAN = "Infinitary_Infinitary_iphonesimulator26.4-arm64.xctestrun";
const LOG = "shared-build-xcodebuild.log";

/**
 * Starts the script over a stand-in Xcode whose build ends with the shell line `ending`. A `stalled` program, when
 * named, reads its input, which stays open until the script ends, after writing its process number beside itself.
 */
function phoneBuild(ending: string, stalled?: "otool" | "tar") {
  const root = scratchDir("infinitary-fork-phone-build-");
  const [project, bin, temp, out, evidence] = ["project", "bin", "temp", "out", "evidence"].map(
    (name) => join(root, name),
  ) as [string, string, string, string, string];
  for (const folder of [project, bin, temp]) mkdirSync(folder);
  for (const name of ["scripts", "tests", "src", "node_modules", "package.json"])
    symlinkSync(join(REPO, name), join(project, name));
  // The record of a whole written set, so the script writes no phone files here.
  writeFileSync(join(project, ".phone-files"), "package.json");
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", project, "-c", "user.name=t", "-c", "user.email=t@t", ...args]);
  git("init", "--quiet");
  git("commit", "--quiet", "--allow-empty", "-m", "base");

  const { xcode } = JSON.parse(readFileSync(join(REPO, "scripts/phone-pin.json"), "utf8")) as {
    xcode: string;
  };
  copyFileSync(join(FIXTURES, "phone-test-plan/xcode-26.4.json"), join(root, "plan"));
  copyFileSync(join(FIXTURES, "phone-bundle-loads/fixed-app.txt"), join(root, "loads"));
  const program = (name: string, script: string) =>
    writeFileSync(join(bin, name), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  program("xcrun", "echo 24A94232");
  program("otool", `cat "${root}/loads"`);
  program(
    "xcodebuild",
    `[ "$1" != -version ] || { echo "Xcode ${xcode}"; echo "Build version 27A9275"; exit; }
while [ "$1" != -derivedDataPath ]; do shift; done
products="$2/Build/Products"
app="$products/Debug-iphonesimulator/Infinitary.app"
mkdir -p "$app/Frameworks"
touch "$app/Infinitary" "$app/Frameworks/libswiftCompatibilitySpan.dylib"
cp "${root}/plan" "$products/${PLAN}"
${ending}`,
  );
  if (stalled) program(stalled, `echo $$ > "${bin}/${stalled}.pid"; exec cat >/dev/null`);

  const build: ChildProcess = spawn(
    process.execPath,
    [
      "--preserve-symlinks",
      "--preserve-symlinks-main",
      // The script refuses every system but a Mac, whose Xcode the stand-ins take the place of.
      "--import",
      'data:text/javascript,Object.defineProperty(process, "platform", { value: "darwin" })',
      join(project, "scripts/phone-build.ts"),
      "--out",
      out,
      "--evidence",
      evidence,
    ],
    {
      cwd: project,
      env: {
        ...process.env,
        PATH: [bin, process.env.PATH].join(delimiter),
        TMPDIR: temp,
        RUNNER_TEMP: "",
        INFINITARY_CHECKS: "local",
        INFINITARY_PHONE_PIN: "",
        INFINITARY_PHONE_PACKAGE_CACHE: "",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let output = "";
  for (const stream of [build.stdout, build.stderr])
    stream?.on("data", (part) => {
      output += part;
    });
  const ended = new Promise<number | null>((resolve) => build.once("close", resolve));
  return {
    build,
    ended,
    output: () => output,
    log: () => (existsSync(join(evidence, LOG)) ? readFileSync(join(evidence, LOG), "utf8") : ""),
    shared: () => (existsSync(out) ? readdirSync(out).sort() : []),
    left: () => readdirSync(temp),
    stalled: () =>
      stalled && existsSync(join(bin, `${stalled}.pid`))
        ? Number(readFileSync(join(bin, `${stalled}.pid`), "utf8"))
        : 0,
  };
}

it("a phone build that passes leaves only the build it shares and its log", async () => {
  const run = phoneBuild("echo '** TEST BUILD SUCCEEDED **'");
  expect(await run.ended, run.output()).toBe(0);
  expect(run.shared()).toEqual(["phone-build.json", "phone-build.tar"]);
  expect(run.log()).toBe("** TEST BUILD SUCCEEDED **\n");
  expect(run.left()).toEqual([]);
});

it("a phone build that fails leaves only its whole log", async () => {
  const line = "PhoneCards.swift:12:5: error: cannot find 'pagerPill' in scope";
  const run = phoneBuild(`echo "${line}"; exit 65`);
  expect(await run.ended).toBe(1);
  expect(run.output()).toContain("build for testing failed (65)");
  expect(run.log()).toBe(`${line}\n`);
  expect(run.shared()).toEqual([]);
  expect(run.left()).toEqual([]);
});

it("a phone build stopped while Xcode builds ends Xcode and leaves only its log", async () => {
  const run = phoneBuild('echo "building in $$"; exec sleep 60');
  await expect.poll(run.log, { timeout: 4_000 }).toMatch(/^building in \d+\n$/);
  expect(run.left()).toHaveLength(1);
  run.build.kill("SIGTERM");
  expect(await run.ended).toBe(1);
  expect(run.left()).toEqual([]);
  const xcode = Number(run.log().match(/\d+/)?.[0]);
  expect(() => process.kill(xcode, 0)).toThrow("ESRCH");
});

/**
 * INF-1665: "A stop sent to the iPhone check's shared build job ends it and removes its scratch folder, also after
 * xcodebuild has exited."
 * Fixture: the stand-in Xcode's build passes, and the bundle check's `otool` or the keeping step's `tar` runs until
 * the script ends.
 * Failure: the stop that ended Xcode only while it built leaves the script waiting on that program, past the case's limit.
 */
it.each([
  { step: "its bundle is checked", stalled: "otool" },
  { step: "its build is kept", stalled: "tar" },
] as const)(
  "a phone build stopped after Xcode, while $step, ends and leaves only its log",
  async ({ stalled }) => {
    const run = phoneBuild("echo '** TEST BUILD SUCCEEDED **'", stalled);
    await expect.poll(run.stalled, { timeout: 4_000 }).toBeGreaterThan(0);
    run.build.kill("SIGTERM");
    expect(await run.ended).toBe(1);
    expect(run.left()).toEqual([]);
    expect(run.shared()).toEqual([]);
    expect(run.log()).toBe("** TEST BUILD SUCCEEDED **\n");
  },
);

/**
 * INF-1646: "a job must fit its limit with room to spare whichever one runs first."
 * Fixture: phone.yml's own step, over the folder its download leaves: empty when no job has shared a build, and the two
 * files `keepPhoneBuild` writes when one has.
 * Failure: a job that runs first and is told a build came builds inside its testing step, as run 53084742786's job 6 did;
 * a later job told none came builds again.
 */
it.each([
  { came: "no build", files: [], found: "false" },
  { came: "a build", files: [PHONE_BUILD_ARCHIVE, PHONE_BUILD_MANIFEST], found: "true" },
])("a phone job whose download brought $came is told so", ({ files, found }) => {
  const temp = scratchDir("infinitary-fork-phone-shared-");
  mkdirSync(join(temp, "phone-build"));
  for (const file of files) writeFileSync(join(temp, "phone-build", file), "");
  const output = join(temp, "output");
  const { jobs } = loadYamlFile(".github/workflows/phone.yml") as {
    jobs: Record<string, { steps: { id?: string; run?: string }[] }>;
  };
  const see = jobs["native-phone"]?.steps.find((step) => step.id === "shared-build")?.run ?? "";
  execFileSync("bash", ["-e", "-c", see], {
    env: { ...process.env, RUNNER_TEMP: temp, GITHUB_OUTPUT: output },
  });
  expect(readFileSync(output, "utf8")).toBe(`found=${found}\n`);
});
