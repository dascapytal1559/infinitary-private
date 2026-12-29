import { execFile } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { demangledDepths, PHONE_TYPE_DEPTH_LIMIT } from "../fork/phone-type-depth";
import { hostEnv } from "../src/core/hostEnv";
import { git } from "../src/core/workspace/git";
import { writeNodeStandIn } from "./helpers/nodeStandIn";
import { scratchDir } from "./helpers/scratchDirs";

// INF-402's approved audit, F12: the fork's phone release lacked the check upstream added
// after outside issue #1308, an app that closed at launch because it could not find a
// library its own bundle carried.
const LOADS = resolve("tests/fixtures/phone-bundle-loads");
// A fork phone build closed at launch on a main-thread stack overflow while Swift first decoded its card face's view
// type, 66 levels deep. Each file lists the type metadata demangling cache variables of a real archive's app dSYM: the
// deepest types and the card face's, from the build before the face went behind AnyView and the build after, whose
// message box still nested 72 levels; and the deepest types of the build whose views all nest at most 40 ("shallow").
const TYPES = resolve("tests/fixtures/phone-type-depth");

/**
 * A repository whose release script runs to its end: an unsigned archive, or with "upload" a signed one it exports,
 * whose app holds the load commands of a real `build` and whose dSYM names the types of a real phone build, `types`.
 * Each run archives only once `atOnce` runs have reached that step, and holds its build folder's database from then on,
 * as a running Xcode does. An upload whose build number a `hold-<build number>` file in `root` names waits at its
 * signing check, where it adds a `.reached` file beside it, until the file goes. Builds go to `builds`; an export
 * leaves its folder and its log bundle in `accountTemp`, apart from TMPDIR, as Xcode's does.
 */
async function releases(
  build: "fixed" | "unfixed",
  types: "before" | "after" | "shallow" = "shallow",
  atOnce = 1,
) {
  const root = scratchDir("fork-phone-");
  const [bin, repo, temp] = ["bin", "repo", "temp"].map((name) => join(root, name)) as [
    string,
    string,
    string,
  ];
  const archiving = join(root, "archiving");
  const accountTemp = join(root, "account-temp");
  for (const folder of [bin, temp, archiving, accountTemp]) mkdirSync(folder, { recursive: true });
  // macOS's own temporary folder is reached through a link.
  symlinkSync(temp, join(root, "linked"));
  for (const file of [
    "fork/release-phone.sh",
    "fork/phone-release-check.ts",
    "fork/phone-type-depth.ts",
    "scripts/ci-job-names.mjs",
    "scripts/phone-bundle-loads.ts",
    "scripts/phone-release-passed.ts",
    "ios/Infinitary/Info.plist",
    "ios/Infinitary/Infinitary.entitlements",
    "ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/PhonePush.swift",
    // The two that name the keychain groups a signed app must hold.
    "ios/Infinitary/InfinitaryKit/Sources/InfinitaryGlance/PhoneGlance.swift",
    "ios/Infinitary/InfinitaryKit/Sources/InfinitaryPush/PhonePushSeal.swift",
  ]) {
    mkdirSync(dirname(join(repo, file)), { recursive: true });
    copyFileSync(file, join(repo, file));
  }
  writeFileSync(join(repo, "scripts/build-phone-tailscale.sh"), "");
  // The generators are tests/phone-files.test.ts's; here the build copy only has to run them.
  for (const script of ["scripts/generate-messages.ts", "scripts/phone-files.ts"])
    writeFileSync(join(repo, script), "");
  const origin = join(root, "origin.git");
  await git(root, ["init", "--bare", "-q", origin]);
  for (const args of [
    ["init", "-q", "-b", "main"],
    ["remote", "add", "origin", origin],
    ["add", "-A"],
    ["-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-q", "-m", "release"],
    ["tag", "v0.8.17"],
  ])
    await git(repo, args);
  const headSha = (await git(repo, ["rev-parse", "HEAD"])).trim();

  writeNodeStandIn(
    join(bin, "xcodebuild"),
    `const { mkdirSync, readdirSync, writeFileSync } = require("node:fs");
const args = process.argv.slice(2);
if (args[0] === "-exportArchive") {
  // The two log lines are a real upload's, from Xcode 27.3.
  const temp = ${JSON.stringify(accountTemp)};
  const run = String(process.pid).padStart(6, "0");
  const bundle = temp + "/Infinitary_2026-12-25_22-11-11." + run + ".xcdistributionlogs";
  const app = temp + "/XcodeDistPipeline.~~~" + run + "/Root/Payload/Infinitary.app";
  console.error('2026-12-25 22:11:11.321 xcodebuild[62023:267616006] [MT] IDEDistribution: -[IDEDistributionLogging _createLoggingBundleAtPath:]: Created bundle at path "' + bundle + '".');
  mkdirSync(bundle);
  mkdirSync(app, { recursive: true });
  writeFileSync(bundle + "/IDEDistributionPipeline.log", "2026-12-25 11:11:28 +0000 [MT] Running /usr/bin/ditto '-V' '" +
    args[args.indexOf("-archivePath") + 1] + "/Products/Applications/Infinitary.app' '" + app + "'\\n");
  process.exit(process.env.UPLOAD_FAILS ? 70 : 0);
}
writeFileSync(${JSON.stringify(archiving)} + "/" + process.pid, "");
while (readdirSync(${JSON.stringify(archiving)}).length < ${atOnce}) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
const data = args[args.indexOf("-derivedDataPath") + 1] + "/XCBuildData";
mkdirSync(data, { recursive: true });
try {
  writeFileSync(data + "/build.db", "", { flag: "wx" });
} catch {
  console.error('error: accessing build database "' + data + '/build.db": disk I/O error');
  process.exit(65);
}
const setting = (name) => args.find((arg) => arg.startsWith(name + "=")).slice(name.length + 1);
const archive = args[args.indexOf("-archivePath") + 1];
const app = archive + "/Products/Applications/Infinitary.app";
mkdirSync(archive + "/dSYMs/Infinitary.app.dSYM/Contents/Resources/DWARF", { recursive: true });
writeFileSync(archive + "/dSYMs/Infinitary.app.dSYM/Contents/Resources/DWARF/Infinitary", "");
mkdirSync(app + "/Frameworks", { recursive: true });
writeFileSync(app + "/Frameworks/libswiftCompatibilitySpan.dylib", "");
for (const [folder, name, id] of [["", "Infinitary", ""], ["/PlugIns/InfinitaryNotifications.appex", "InfinitaryNotifications", ".notifications"],
  ["/PlugIns/InfinitaryWidget.appex", "InfinitaryWidget", ".widget"]]) {
  mkdirSync(app + folder, { recursive: true });
  writeFileSync(app + folder + "/" + name, "");
  const values = { CFBundleIdentifier: "capytal.phoneapps.infinitary" + id, CFBundleDisplayName: "Infinitary",
    CFBundleShortVersionString: setting("MARKETING_VERSION"), CFBundleVersion: setting("CURRENT_PROJECT_VERSION") };
  writeFileSync(app + folder + "/Info.plist", '<plist version="1.0"><dict>' +
    Object.entries(values).map(([key, value]) => "<key>" + key + "</key><string>" + value + "</string>").join("") + "</dict></plist>");
}`,
  );
  writeNodeStandIn(
    join(bin, "otool"),
    `const { existsSync, readFileSync } = require("node:fs");
const part = { Infinitary: "app", InfinitaryWidget: "widget", InfinitaryNotifications: "notifications" }[require("node:path").basename(process.argv.at(-1))];
const read = (build) => ${JSON.stringify(LOADS)} + "/" + build + "-" + part + ".txt";
// The notification part needed no fix, so only its fixed reading was kept.
process.stdout.write(readFileSync(existsSync(read("${build}")) ? read("${build}") : read("fixed"), "utf8"));`,
  );
  writeNodeStandIn(
    join(bin, "nm"),
    `process.stdout.write(require("node:fs").readFileSync(${JSON.stringify(join(TYPES, `${types}-symbols.txt`))}, "utf8"));`,
  );
  writeNodeStandIn(join(bin, "go"), "");
  writeNodeStandIn(join(bin, "pnpm"), "");
  writeNodeStandIn(
    join(bin, "gh"),
    `const { existsSync, writeFileSync } = require("node:fs");
const args = process.argv.slice(2);
const sha = ${JSON.stringify(headSha)};
const dispatched = ${JSON.stringify(join(root, "dispatched"))};
if (args[0] === "api") {
  const path = args[1] || "";
  if (path.includes("phone.yml/runs")) {
    if (process.env.PHONE_CHECK_FAILS) {
      // An affected request passed at this commit and is listed before the whole one the release starts.
      const affected = { id: 901, head_sha: sha, display_title: "phone · affected request", status: "completed", conclusion: "success" };
      const whole = { id: 902, head_sha: sha, display_title: "phone · whole request", status: "in_progress", conclusion: null };
      process.stdout.write(JSON.stringify({ workflow_runs: [affected, ...(existsSync(dispatched) ? [whole] : [])] }));
      process.exit(0);
    }
    process.stdout.write(JSON.stringify({ workflow_runs: [{ id: 900, head_sha: sha, display_title: "phone · whole request", status: "completed", conclusion: "success" }] }));
    process.exit(0);
  }
  process.stdout.write(JSON.stringify({ workflow_runs: [], jobs: [] }));
  process.exit(0);
}
if (args[0] === "workflow" && args[1] === "run") {
  writeFileSync(dispatched, "");
  process.exit(0);
}
if (args[0] === "run" && args[1] === "watch") {
  if (args[2] === "902") {
    console.error("iPhone simulator screen check run 902 failed");
    process.exit(1);
  }
  process.exit(0);
}
process.exit(0);`,
  );
  // What a real upload's parts are signed with, under the script's example team.
  writeNodeStandIn(
    join(bin, "codesign"),
    `const { existsSync, writeFileSync } = require("node:fs");
const bundle = process.argv.at(-1);
const hold = ${JSON.stringify(join(root, "hold-"))} + /infinitary-fork\\/([^/]+)/.exec(bundle)[1];
if (existsSync(hold)) writeFileSync(hold + ".reached", "");
while (existsSync(hold)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
const app = bundle.endsWith("/Infinitary.app");
const groups = [...(app ? [""] : []), ".push", ".glance"].map((group) => "<string>ABCDE12345.capytal.phoneapps.infinitary" + group + "</string>");
process.stdout.write('<plist version="1.0"><dict>' + (app ? "<key>aps-environment</key><string>development</string>" +
  "<key>com.apple.developer.usernotifications.time-sensitive</key><true/>" : "") +
  "<key>keychain-access-groups</key><array>" + groups.join("") + "</array></dict></plist>");`,
  );
  const key = join(root, "AuthKey_XYZ123ABCD.p8");
  writeFileSync(key, "", { mode: 0o600 });
  writeFileSync(
    join(root, "release.env"),
    `APPLE_TEAM_ID=ABCDE12345
ASC_KEY_ID=XYZ123ABCD
ASC_ISSUER_ID=00000000-0000-0000-0000-000000000000
ASC_KEY_PATH=${key}
`,
  );

  const run = (
    buildNumber: string,
    how: "check" | "upload" | "failing upload" | "failing phone check" = "check",
  ) =>
    promisify(execFile)(
      "bash",
      [join(repo, "fork/release-phone.sh"), ...(how === "check" ? ["--check"] : [])],
      {
        env: {
          ...hostEnv({
            TMPDIR: join(root, "linked"),
            PHONE_APPS_CONFIG: join(root, how === "check" ? "none.env" : "release.env"),
            PHONE_APPS_BUILD_DIR: join(root, "builds"),
            PHONE_RELEASE_REPO: "a-fork/infinitary",
            BUILD_NUMBER: buildNumber,
            ...(how === "failing upload" ? { UPLOAD_FAILS: "1" } : {}),
            ...(how === "failing phone check" ? { PHONE_CHECK_FAILS: "1" } : {}),
          }),
          PATH: `${bin}:${resolve(process.execPath, "..")}:/usr/bin:/bin:/usr/sbin:/sbin`,
        },
      },
    );
  return { root, accountTemp, builds: join(root, "builds/infinitary-fork"), run };
}

const archive = async (...builds: Parameters<typeof releases>) =>
  (await releases(...builds)).run("1");

const exportFolders = (accountTemp: string) =>
  readdirSync(accountTemp).filter((name) => name.startsWith("XcodeDistPipeline."));

describe.runIf(process.platform === "darwin")(
  "the fork's phone release",
  { timeout: 60_000 },
  () => {
    it("stops at an archive whose app would close at launch", async () => {
      await expect(archive("unfixed")).rejects.toMatchObject({
        stderr: expect.stringContaining("requires @rpath/libswiftCompatibilitySpan.dylib"),
      });
    });

    it("goes on with one whose app finds its libraries", async () => {
      expect((await archive("fixed")).stdout).toContain("check passed");
    });

    it("stops at an archive whose view types nest past the limit", async () => {
      await expect(archive("fixed", "before")).rejects.toMatchObject({
        stderr: expect.stringContaining(`nest deeper than ${PHONE_TYPE_DEPTH_LIMIT} levels`),
      });
    });

    // The goal of the follow-up to the card face's fix: every type at most 40 levels, so the build that fixed only the
    // face, whose message box nests 72, is stopped too.
    it("stops at the build whose message box still nested 72 levels", async () => {
      await expect(archive("fixed", "after")).rejects.toMatchObject({
        stderr: expect.stringContaining("72 levels: <<opaque return type of View.onChange"),
      });
    });

    // Two releases of one commit ran at once on one Xcode build folder: one stopped with a disk I/O error on its build
    // database and uploaded nothing.
    it("finishes two runs at once", async () => {
      const { run } = await releases("fixed", "shallow", 2);
      for (const { stdout } of await Promise.all([run("1"), run("2")]))
        expect(stdout).toContain("check passed");
    });

    it("refuses the second of two runs that would take one build number", async () => {
      const { run } = await releases("fixed");
      const runs = await Promise.allSettled([run("1"), run("1")]);
      expect(runs.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
      expect(runs.find(({ status }) => status === "rejected")).toMatchObject({
        reason: { stderr: expect.stringContaining("another run already took build 1") },
      });
    });

    // Each upload left about 270 MB in the account's temporary folder and its whole archive among the builds, until a
    // Mac's disk ran low. The folder names are that Mac's; 73616 is 07:36:16, before 160033.
    it("keeps only the newest build once it uploads, and removes the folder its export made", async () => {
      const { accountTemp, builds, run } = await releases("fixed");
      const others = [
        "20261224.20029",
        "20261224.73616",
        "check-20261224.20700",
        "20261225.105333",
      ];
      for (const folder of [...others, "DerivedData"])
        mkdirSync(join(builds, folder, "Infinitary.xcarchive"), { recursive: true });
      mkdirSync(join(accountTemp, "XcodeDistPipeline.~~~hyP1Nk/Root"), { recursive: true });

      await run("20261224.160033", "upload");

      expect(readdirSync(builds).sort()).toEqual([
        "20261224.160033",
        "20261225.105333",
        "DerivedData",
      ]);
      expect(exportFolders(accountTemp)).toEqual(["XcodeDistPipeline.~~~hyP1Nk"]);
    });

    it("removes the folder its export made and no build when the upload fails", async () => {
      const { accountTemp, builds, run } = await releases("fixed");
      mkdirSync(join(builds, "20261224.73616"), { recursive: true });

      await expect(run("20261224.160033", "failing upload")).rejects.toMatchObject({
        stderr: expect.stringContaining("failed: xcodebuild"),
      });

      expect(readdirSync(builds).sort()).toEqual(["20261224.160033", "20261224.73616"]);
      expect(exportFolders(accountTemp)).toEqual([]);
    });

    // Two uploads of this app did run at once. The signing check writes nothing to the log, so no command it runs
    // shows that the folder is in use.
    it("leaves an older build whose run is still going when it uploads", async () => {
      const { root, builds, run } = await releases("fixed");
      const hold = join(root, "hold-20261225.105410");
      writeFileSync(hold, "");
      await Promise.all([
        run("20261225.105410", "upload"),
        expect
          .poll(() => existsSync(`${hold}.reached`), { timeout: 30_000 })
          .toBe(true)
          .then(() => run("20261225.105413", "upload"))
          .finally(() => rmSync(hold)),
      ]);
      expect(readdirSync(builds).sort()).toEqual(["20261225.105410", "20261225.105413"]);
    });

    // The captain's TestFlight rule asks for a whole iPhone check: a nearby-parts pass at the commit, listed first,
    // let a build through while the whole check it started was failing.
    it("stops before archiving when the whole iPhone check fails, whatever an affected one did", async () => {
      const { builds, run } = await releases("fixed");
      await expect(run("20261227.220000", "failing phone check")).rejects.toMatchObject({
        stderr: expect.stringContaining("failed: node"),
      });
      expect(existsSync(join(builds, "20261227.220000", "Infinitary.xcarchive"))).toBe(false);
    });

    it("reads the card face's type as deep as it was when the phone closed at launch", async () => {
      // The face's symbol in the build that closed at launch, and in the build after it went behind AnyView.
      const faces = ["before", "after"].map((types) =>
        readFileSync(join(TYPES, `${types}-face.txt`), "utf8").trim(),
      );
      expect((await demangledDepths(faces)).map(({ depth }) => depth)).toEqual([66, 29]);
    });

    // On GitHub's Mac, whose Xcode is older than the one that built these archives, every type read as 0 levels and
    // the check passed them all.
    it("refuses a type its demangler cannot read, instead of counting it as shallow", async () => {
      const [whole] = readFileSync(join(TYPES, "shallow-symbols.txt"), "utf8").split("\n");
      const cut = `${whole!.slice(0, 200)}Md`;
      await expect(demangledDepths([whole!, cut])).rejects.toThrow(/read 1 of 2 run-time types/);
    });
  },
);
