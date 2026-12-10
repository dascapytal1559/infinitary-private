# Infinitary fork

This repository is the captain's fork of [Infinitary](https://github.com/infinitary-labs/infinitary-apps) (MIT).
`main` is upstream's newest stable tag (`vX.Y.Z`, never an alpha or upstream's `main`) plus the departures listed below, and nothing else.
Everything not listed here is upstream's, unchanged: its `README.md` and `AGENTS.md` describe the app, and they govern work on upstream's own code.

The fork starts vanilla and stays thin: a feature is ported only when he cannot live without it, and each one gets a line below.

## Every departure from upstream

| File | What it does | Why |
| --- | --- | --- |
| [FORK.md](FORK.md) | This list | One place that says how the fork differs |
| [fork/go-live.sh](fork/go-live.sh) | Builds, signs and installs the app, with its updater off | His one way to put a commit of `main` on this Mac |

No upstream file is changed.

## The app it builds

The fork's build is upstream's app with upstream's own identity: named Infinitary, bundle id `com.getinfinitary.infinitary`, installed at `/Applications/Infinitary.app`, keeping its saved data in `~/Library/Application Support/infinitary`.
It replaces the stock install and starts from a blank slate: the stock install's data, accounts and sign-ins are set aside, and anything from them is ported over deliberately.
It differs from a release in three ways, all made by `go-live.sh` at build time:

- **The updater is off.** Upstream's build marks the bundle as a copy installed from the disk image (`scripts/mark-mac-installation.mjs`), which turns on its self-installing updater and a daily read of `downloads.getinfinitary.com` that carries an active-day mark. `go-live.sh` removes that mark, so the app reads its installation as unconfirmed: it reads no feed, sends no mark, offers no update and greys out Check for Updates ([src/core/update/updateChecker.ts](src/core/update/updateChecker.ts), `createInstalledUpdateChecker`). Settings → Version then says Infinitary could not confirm how this copy was installed and points at the releases page; ignore that advice, since the fork updates only through `go-live.sh`.
- **Reporting is off with no change.** Diagnostics have no destination in a build from source: their site id is baked in only when `INFINITARY_UMAMI_WEBSITE_ID` is set at build time ([electron.vite.config.ts](electron.vite.config.ts)), and `go-live.sh` never sets it. The Diagnostics switch may still read on; nothing is sent either way.
- **It is signed with his Apple Development certificate**, not Infinitary Labs' Developer ID, with no hardened runtime or entitlements. macOS privacy grants such as the microphone belong to a signature, so the fork asks for them again.

Its version is upstream's newest stable tag under the commit, stamped the way upstream's release workflow stamps it; `package.json`'s own version names no release.

## Going live

`fork/go-live.sh` builds `main` (or `--ref <commit>`) in a fresh clone under `$TMPDIR`, so the checkout it runs from never changes:

1. It refuses when Infinitary runs: any process from `/Applications/Infinitary.app`, the windowless background copy included, or any copy holding the data folder's single-instance lock. It says how to stop the background copy.
2. It installs exactly what upstream's lockfile pins (`pnpm install --frozen-lockfile`), each package checked against the lockfile's integrity hash and nothing resolved fresh. The captain's seven-day wait governs choosing a version, not installing a pinned one.
3. It runs the steps of `package.json`'s `package:mac` in order, packaging with upstream's `electron-builder.yml` as the release workflow does, with electron-builder's signing off.
4. It removes the installation mark, signs the bundle (`codesign --force --deep --timestamp=none`) and verifies it (`codesign --verify --deep --strict`). `--build-only` stops here, keeps the build folder and prints the app's path.
5. It checks again that Infinitary is not running, then:
   - **Over the stock app** (the installed app is not signed with his certificate: the first go-live), it moves the stock app's data folder, whole, to `~/Library/Application Support/infinitary.before-fork-<date>/`, moves the stock app inside that folder, and writes a `SET-ASIDE-NOTE.md` there saying what it is, why and how to go back. Nothing is deleted; it goes on his word. The app goes inside the folder rather than beside the new one in `/Applications`, where macOS could still open it for the bundle id both share.
   - **Over a fork build** (every later go-live), it copies the data folder and the old app, copy-on-write, into `~/Library/Application Support/infinitary.before-go-live-<time>/` with a `NOTE.md`, and keeps the data in place. Saved data only moves forward: once the new build opens it, an older app refuses it, so this copy is the way back. Delete a copy once the build it went live with has run a week with no trouble.
6. It puts the new app in place of the old one and verifies its signature again.

## Taking upstream

- Merge only upstream's stable tags. A merge that changes `package.json`'s `package:mac` steps, the release workflow's packaging flags, or `scripts/mark-mac-installation.mjs` changes `go-live.sh` too.
- Before a go-live, check in the source that the data the running version saved opens in the new one: its database migrations and `docs/saved-data-compatibility.md`.
- Read each release for safety before it goes live, as the first read did: network calls, the updater, git, secrets, the scripting door, permissions, background items and other tools' folders in full, and the release notes for the rest.
