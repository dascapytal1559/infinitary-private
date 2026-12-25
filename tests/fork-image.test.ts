import { execFile } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { hostEnv } from "../src/core/hostEnv";
import { pathWithOwnPython } from "./helpers/ownPython";
import { scratchDir } from "./helpers/scratchDirs";

// HOS-311's approved plan, part image (the captain's "Start the next step"): the phone lines'
// virtual Mac image drops iOS 26.1, the visionOS, watchOS and tvOS simulators, Flutter, the
// Android SDK, the Ruby and Dart caches, Kiro and the cached base, and every rebuild does the
// same. Run the real fork/image.sh and image-slim-guest.sh against a stand-in tart whose
// "virtual Mac" is a folder, with stand-ins for Xcode's and Homebrew's tools inside it.
const execute = promisify(execFile);
const IMAGE = "infinitary-lane";
const BASE = "ghcr.io/cirruslabs/macos-tahoe-xcode";

// The pin and `xcrun simctl runtime list -j` as ZM4's image read on 26 December 2026.
const PIN = {
  xcode: "27.1",
  devices: {
    iphone: { name: "iPhone 16", ios: "27.0", iosBuild: "24A434" },
    ipad: { name: "iPad Pro 11-inch (M4)", ios: "27.0", iosBuild: "24A434" },
    duo: { name: "iPhone Duo", ios: "27.1", iosBuild: "24A94425" },
  },
};
const runtime = (identifier: string, platform: string, os: string, v: string, build: string) => [
  identifier,
  {
    build,
    identifier,
    platformIdentifier: `com.apple.platform.${platform}`,
    runtimeIdentifier: `com.apple.CoreSimulator.SimRuntime.${os}-${v.replace(".", "-")}`,
    state: "Ready",
    version: v,
  },
];
const IOS_27_0 = "2ACAB20A-77D7-446D-B7EC-0013D4BF4431";
const IOS_27_1 = "C96005AD-F770-4FE7-A82D-6D29BC3AD2B3";
const VISION_OS = "3F68FF82-C7F6-4378-9C91-B2633D15E50F";
const IOS_26_1 = "83A5224F-42B2-4E41-8055-390F3A821C92";
const TV_OS = "617F6920-F128-44A1-BA27-C18BE7690DE9";
const WATCH_OS = "53577A64-6301-412C-9545-35033F0E2C75";
const UNPINNED = [VISION_OS, IOS_26_1, TV_OS, WATCH_OS];
const RUNTIMES = Object.fromEntries([
  runtime(IOS_27_0, "iphonesimulator", "iOS", "27.0", "24A434"),
  runtime(VISION_OS, "xrsimulator", "xrOS", "27.0", "24M362"),
  runtime(IOS_26_1, "iphonesimulator", "iOS", "26.1", "23B80"),
  runtime(TV_OS, "appletvsimulator", "tvOS", "27.0", "24J360"),
  runtime(WATCH_OS, "watchsimulator", "watchOS", "27.0", "24R362"),
  runtime(IOS_27_1, "iphonesimulator", "iOS", "27.1", "24A94425"),
]);
const TOOLS_GONE = ["flutter", "android-sdk", ".android", ".rbenv", ".pub-cache", ".dart-tool"];
// What the plan leaves in the image's home.
const KEPT = ["tool-cache", "Library"];

const TART = `#!/bin/bash
# Each virtual Mac is a folder under vms/; run records its shared folders and holds until the
# guest shuts down or stop; exec runs the command in the folder's home.
state="$TART_STAND_IN"
echo "$*" >> "$state/calls"
vm="$state/vms/$2"
case "$1" in
  get) [ -d "$vm" ] && echo '{"CPU": 6, "Memory": 8192}' ;;
  set) [ -d "$vm" ] ;;
  clone) [ -d "$vm" ] && [ ! -e "$state/vms/$3" ] && cp -R "$vm" "$state/vms/$3" ;;
  rename) [ -d "$vm" ] && [ ! -e "$state/vms/$3" ] && mv "$vm" "$state/vms/$3" ;;
  run)
    [ -d "$vm" ] || exit 1
    shift 2
    : > "$vm/shares"
    for arg; do
      case "$arg" in
        --dir=*) spec="\${arg#--dir=}"; printf '%s\\t%s\\n' "\${spec%%:*}" "$(echo "\${spec#*:}" | sed 's/:ro$//')" >> "$vm/shares" ;;
      esac
    done
    touch "$vm/running"
    while [ -e "$vm/running" ]; do sleep 0.05; done ;;
  exec)
    [ -e "$vm/running" ] || exit 1
    case "$*" in *"shutdown -h now"*) rm "$vm/running"; exit 0 ;; esac
    shift 2
    args=()
    for arg; do
      while IFS=$'\\t' read -r share path; do arg="\${arg//\\/Volumes\\/My\\\\ Shared\\\\ Files\\/$share/$path}"; arg="\${arg//\\/Volumes\\/My Shared Files\\/$share/$path}"; done < "$vm/shares"
      args+=("$arg")
    done
    HOME="$vm/home" exec "\${args[@]}" ;;
  stop) rm -f "$vm/running" ;;
  delete)
    if [ -d "$vm" ]; then rm -rf "$vm"
    else grep -qxF "$2" "$state/oci" && grep -vxF "$2" "$state/oci" > "$state/oci.next"; mv "$state/oci.next" "$state/oci"
    fi ;;
  list) cat "$state/oci" ;;
  *) exit 64 ;;
esac
`;

const XCRUN = `#!/usr/bin/env python3
import json, os, sys
home = os.environ["HOME"]
state = os.path.join(home, "runtimes.json")
with open(state) as f: runtimes = json.load(f)
args = sys.argv[1:]
if args == ["simctl", "runtime", "list", "-j"]:
    print(json.dumps(runtimes))
elif args[:3] == ["simctl", "runtime", "delete"]:
    del runtimes[args[3]]
    with open(state, "w") as f: json.dump(runtimes, f)
    with open(os.path.join(home, "deleted"), "a") as f: f.write(args[3] + "\\n")
elif args[:3] == ["simctl", "runtime", "add"]:
    with open(os.path.join(home, "added"), "a") as f: f.write(args[3] + "\\n")
elif args == ["simctl", "list", "runtimes", "available"] or args == ["simctl", "list", "runtimes"]:
    for r in runtimes.values():
        os_name = r["runtimeIdentifier"].split(".")[-1].split("-")[0]
        print(f"{os_name} {r['version']} ({r['version']} - {r['build']}) - {r['runtimeIdentifier']}")
elif args != ["simctl", "delete", "unavailable"]:
    sys.exit(64)
`;

const GUEST_TOOLS: Record<string, string> = {
  xcrun: XCRUN,
  xcodebuild: `#!/bin/sh\nprintf 'Xcode 27.1\\nBuild version 27A9275\\n'\n`,
  brew: `#!/bin/sh
case "$*" in
  "list --cask kiro-cli") [ -e "$HOME/kiro" ] ;;
  "uninstall --cask kiro-cli") rm "$HOME/kiro" ;;
  *) exit 64 ;;
esac
`,
  // The dyld caches sit outside the home, so only record what would be removed.
  sudo: `#!/bin/sh\necho "$*" >> "$HOME/sudo"\n`,
};

// Upstream's image.sh stands for its long build: it leaves the image it is asked for, and
// runs upstream's real runtime import step with what it was handed.
const UPSTREAM_IMAGE = `#!/bin/bash
set -euo pipefail
home="$TART_STAND_IN/vms/$1/home"
cp -R "$TART_STAND_IN/vms/built-from-base" "$TART_STAND_IN/vms/$1"
HOME="$home" PATH="$home/bin:$PATH" /bin/bash "$(dirname "\${BASH_SOURCE[0]}")/runtime.sh" install "$IOS_RUNTIME_VERSION" "$IOS_RUNTIME_DMG"
`;

function fixture(runtimes: object = RUNTIMES) {
  const root = scratchDir("infinitary-fork-image-");
  const state = join(root, "tart");
  const repo = join(root, "Application Support", "repo");
  mkdirSync(join(repo, "fork"), { recursive: true });
  mkdirSync(join(repo, "scripts", "virtual-mac"), { recursive: true });
  for (const file of [
    "fork/image.sh",
    "fork/image-slim-guest.sh",
    "scripts/virtual-mac/vm.sh",
    "scripts/virtual-mac/runtime.sh",
  ])
    copyFileSync(file, join(repo, file));
  chmodSync(join(repo, "fork/image.sh"), 0o755);
  writeFileSync(join(repo, "scripts/phone-pin.json"), JSON.stringify(PIN));
  writeFileSync(join(repo, "scripts/virtual-mac/image.sh"), UPSTREAM_IMAGE, { mode: 0o755 });

  const makeImage = (name: string) => {
    const home = join(state, "vms", name, "home");
    mkdirSync(join(home, "bin"), { recursive: true });
    for (const folder of [...TOOLS_GONE, ...KEPT]) mkdirSync(join(home, folder));
    writeFileSync(join(home, "kiro"), "");
    writeFileSync(join(home, "runtimes.json"), JSON.stringify(runtimes));
    for (const [tool, body] of Object.entries(GUEST_TOOLS))
      writeFileSync(join(home, "bin", tool), body, { mode: 0o755 });
    // A login shell rebuilds PATH from the system's, so the profile puts the stand-ins back.
    writeFileSync(join(home, ".bash_profile"), 'PATH="$HOME/bin:$GUEST_PYTHON:$PATH"\n');
  };
  makeImage(IMAGE);
  makeImage("built-from-base");
  writeFileSync(join(state, "oci"), `${BASE}:27.1\n${BASE}@sha256:2e0dce09\nghcr.io/other:1\n`);
  writeFileSync(join(root, "tart.sh"), TART, { mode: 0o755 });

  const path = pathWithOwnPython(hostEnv().PATH);
  const env = {
    ...hostEnv(),
    PATH: path,
    GUEST_PYTHON: path.split(":")[0],
    TART: join(root, "tart.sh"),
    TART_STAND_IN: state,
    BASE_IMAGE: "",
  };
  const run = async (...args: string[]) => {
    try {
      const { stdout, stderr } = await execute("bash", [join(repo, "fork/image.sh"), ...args], {
        env,
      });
      return { code: 0, output: `${stdout}${stderr}` };
    } catch (error) {
      const failed = error as { code: number; stdout: string; stderr: string };
      return { code: failed.code, output: `${failed.stdout}${failed.stderr}` };
    }
  };
  const images = () =>
    readdirSync(join(state, "vms"))
      .filter((name) => name !== "built-from-base")
      .sort();
  const home = (image: string) => join(state, "vms", image, "home");
  const deleted = (image: string) =>
    readFileSync(join(home(image), "deleted"), "utf8")
      .trim()
      .split("\n")
      .sort();
  const present = (image: string) =>
    [...TOOLS_GONE, "kiro", ...KEPT].filter((name) => existsSync(join(home(image), name)));
  const bases = () => readFileSync(join(state, "oci"), "utf8").trim().split("\n");
  const calls = () => readFileSync(join(state, "calls"), "utf8").trim().split("\n");
  return { run, images, home, deleted, present, bases, calls };
}

describe("the fork's smaller phone image", { timeout: 60_000 }, () => {
  it("removes what the plan names from a copy and leaves the image it copied", async () => {
    const f = fixture();
    const result = await f.run("--copy", IMAGE, "slim");
    expect(result).toMatchObject({ code: 0 });
    expect(f.deleted("slim")).toEqual([...UNPINNED].sort());
    expect(f.present("slim")).toEqual(KEPT);
    expect(readFileSync(join(f.home("slim"), "sudo"), "utf8")).toContain(
      "com.apple.CoreSimulator.SimRuntime.iOS-26-1.23B80",
    );
    expect(f.present(IMAGE)).toEqual([...TOOLS_GONE, "kiro", ...KEPT]);
    expect(existsSync(join(f.home(IMAGE), "deleted"))).toBe(false);
    // The copy goes back to the size the image carried.
    expect(f.calls()).toContain("set slim --cpu 6 --memory 8192");
  });

  it("fails and leaves no copy when a pinned iOS build is missing", async () => {
    const f = fixture({ ...RUNTIMES, [IOS_27_1]: undefined });
    const result = await f.run("--copy", IMAGE, "slim");
    expect(result.code).toBe(1);
    expect(result.output).toContain("The pinned iOS build 24A94425 is not available.");
    expect(f.images()).toEqual([IMAGE]);
    expect(f.present(IMAGE)).toEqual([...TOOLS_GONE, "kiro", ...KEPT]);
  });

  it("rebuilds without importing iOS 26.1, publishes the slimmed image and drops the base", async () => {
    const f = fixture(
      Object.fromEntries(Object.entries(RUNTIMES).filter(([id]) => id !== IOS_26_1)),
    );
    const result = await f.run();
    expect(result).toMatchObject({ code: 0 });
    expect(f.images()).toEqual([IMAGE]);
    expect(f.present(IMAGE)).toEqual(KEPT);
    expect(existsSync(join(f.home(IMAGE), "added"))).toBe(false);
    expect(f.bases()).toEqual(["ghcr.io/other:1"]);
  });

  it("keeps the published image and the base when the slimming fails", async () => {
    const f = fixture({ ...RUNTIMES, [IOS_27_1]: undefined });
    const result = await f.run();
    expect(result.code).toBe(1);
    expect(f.images()).toEqual([IMAGE]);
    expect(f.present(IMAGE)).toEqual([...TOOLS_GONE, "kiro", ...KEPT]);
    expect(f.bases()).toHaveLength(3);
  });
});
