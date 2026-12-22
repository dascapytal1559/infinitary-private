import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { BUILDS_URL } from "../update/releaseBuilds";
import { buildDownloadUrl, buildUpdateTarget } from "../update/updateChannels";
import { FarBuilds, releaseReadsPublished } from "./farBuilds";
import { PublishedBuilds } from "./publishedBuilds";

// The review of the package install order: a computer that runs Infinitary
// from a system package other than the deb, such as an rpm, is shown the
// line for its own package, from where this version publishes it.
const version = "0.6.0";
const rpm = {
  url: buildDownloadUrl(version, `infinitary-${version}-linux-x86_64.rpm`),
  sha256: "a".repeat(64),
};

const release = buildUpdateTarget({
  version,
  assetName: `infinitary-${version}-linux-x86_64.rpm`,
  sha256: rpm.sha256,
  sourceCommit: "affbc83e0b6ed93d40ca01e6d287823df02e7d39",
});

function farBuilds() {
  const requests: string[] = [];
  const published = new PublishedBuilds({
    version,
    dir: join(scratchDir("infinitary-far-package-"), "builds"),
    buildsUrl: BUILDS_URL,
    fetchImpl: async (input) => {
      const url = String(input);
      requests.push(url);
      if (url === BUILDS_URL)
        return Response.json({
          schemaVersion: 1,
          channels: {
            stable: {
              version,
              releaseUrl: release.releaseUrl,
              sourceCommit: release.sourceCommit,
              systems: { linux: { x64: { rpm } } },
            },
          },
        });
      return new Response(null, { status: 404 });
    },
  });
  return { requests, builds: new FarBuilds({ own: () => null, published, chip: "arm64" }) };
}

it("finds an rpm where the builds file publishes this version's, and none for a kind it does not", async () => {
  const { requests, builds } = farBuilds();
  expect(await builds.linuxPackageDownload("x64", "rpm")).toEqual(rpm);
  expect(await builds.linuxPackageDownload("x64", "nix")).toBeNull();
  expect(await builds.linuxPackageDownload("arm64", "rpm")).toBeNull();
  // A kind with no file of its own on the release is read from the builds file alone.
  expect(requests.every((url) => url === BUILDS_URL)).toBe(true);
});

// FORK.md, "Other Macs get the fork's own build": a fork build is numbered
// like upstream's release, so reading the published builds had another Mac
// download upstream's signed copy in place of the fork's own.
it("reads no published builds in a fork build, wherever it runs, and still does in a release", () => {
  const resources = join(
    scratchDir("infinitary-far-fork-"),
    "work",
    "app",
    "Infinitary.app",
    "Contents",
    "Resources",
  );
  mkdirSync(resources, { recursive: true });
  const release = { packaged: true, flavor: "release", resourcesDir: resources } as const;
  expect(releaseReadsPublished(release)).toBe(true);

  // As fork/go-live.sh writes it, for the copy it installs in /Applications.
  writeFileSync(
    join(resources, "fork-build.json"),
    `${JSON.stringify({
      commit: "ddcccee11cc1625d6b13f890f2715d39a19a1942",
      repo: "/Users/captain/Projects/infinitary-fork",
      installPath: "/Applications/Infinitary.app",
    })}\n`,
  );
  expect(releaseReadsPublished(release)).toBe(false);
});
