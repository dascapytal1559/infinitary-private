import { execFile } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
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
 * A repository whose release script runs to the end of an unsigned archive, whose app holds the load commands of a real
 * `build` and whose dSYM names the types of a real phone build, `types`. Each run archives only once `atOnce` runs have
 * reached that step, and holds its build folder's database from then on, as a running Xcode does.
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
  const sources = join(repo, "ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit");
  for (const folder of [bin, temp, archiving, sources, join(repo, "scripts"), join(repo, "fork")])
    mkdirSync(folder, { recursive: true });
  // macOS's own temporary folder is reached through a link.
  symlinkSync(temp, join(root, "linked"));
  for (const file of [
    "fork/release-phone.sh",
    "fork/phone-type-depth.ts",
    "scripts/phone-bundle-loads.ts",
    "ios/Infinitary/Info.plist",
    "ios/Infinitary/Infinitary.entitlements",
    "ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/PhonePush.swift",
  ])
    copyFileSync(file, join(repo, file));
  writeFileSync(join(repo, "scripts/build-phone-tailscale.sh"), "");
  for (const args of [
    ["init", "-q", "-b", "main"],
    ["add", "-A"],
    ["-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-q", "-m", "release"],
    ["tag", "v0.8.17"],
  ])
    await git(repo, args);

  writeNodeStandIn(
    join(bin, "xcodebuild"),
    `const { mkdirSync, readdirSync, writeFileSync } = require("node:fs");
const args = process.argv.slice(2);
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

  return (buildNumber: string) =>
    promisify(execFile)("bash", [join(repo, "fork/release-phone.sh"), "--check"], {
      env: {
        ...hostEnv({
          TMPDIR: join(root, "linked"),
          PHONE_APPS_CONFIG: join(root, "none.env"),
          PHONE_APPS_BUILD_DIR: join(root, "builds"),
          BUILD_NUMBER: buildNumber,
        }),
        PATH: `${bin}:${resolve(process.execPath, "..")}:/usr/bin:/bin:/usr/sbin:/sbin`,
      },
    });
}

const archive = async (...builds: Parameters<typeof releases>) => (await releases(...builds))("1");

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
      const run = await releases("fixed", "shallow", 2);
      for (const { stdout } of await Promise.all([run("1"), run("2")]))
        expect(stdout).toContain("check passed");
    });

    it("refuses the second of two runs that would take one build number", async () => {
      const run = await releases("fixed");
      const runs = await Promise.allSettled([run("1"), run("1")]);
      expect(runs.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
      expect(runs.find(({ status }) => status === "rejected")).toMatchObject({
        reason: { stderr: expect.stringContaining("another run already took build 1") },
      });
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
