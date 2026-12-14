# Infinitary fork

This repository is the captain's fork of [Infinitary](https://github.com/infinitary-labs/infinitary-apps) (MIT).
`main` is upstream's code plus the departures listed below.
Everything not listed here is upstream's, unchanged: its `README.md` and `AGENTS.md` describe the app, and they govern work on upstream's own code.

## Every departure from upstream

| File | What it does | Why |
| --- | --- | --- |
| [FORK.md](FORK.md) | This list | One place that says how the fork differs |
| [fork/go-live.sh](fork/go-live.sh) | Builds, signs and installs the app, with upstream's updater off | His way to put a commit of `main` on this Mac |
| The fork's own updater ([forkUpdates.ts](src/core/update/forkUpdates.ts), wired in [updateChecker.ts](src/core/update/updateChecker.ts), [homeUpdateChecker.ts](src/core/update/homeUpdateChecker.ts), [services.ts](src/core/services.ts), [crewUpdates.ts](src/core/orchestrator/crewUpdates.ts), [electronHost.ts](src/main/host/electronHost.ts), [UpdateIndicator.tsx](src/renderer/src/app/UpdateIndicator.tsx) and the update messages; checked by [forkUpdates.git.test.ts](src/core/update/forkUpdates.git.test.ts)) | A go-live build builds `main` when it moves, installs the build by itself once nothing is working, and offers Update and restart ([Updating itself](#updating-itself)) | He ships changes many times a day. Upstream updates the home computer only on a click; here the click is replaced by waiting until a restart cuts no work |
| [Checks by day](#checks-by-day), pointed to from [AGENTS.md](AGENTS.md) | A change runs its own checks by day; the whole suite runs at night | Sweeping the suite for every change held each one for hours |
| [fork/release-phone.sh](fork/release-phone.sh) | Builds the iPhone app as Infinitary Fork and uploads it to internal TestFlight | Upstream's phone release signs as Infinitary Labs and runs only in their workflow |
| [src/renderer/src/character/crew/](src/renderer/src/character/crew/), [src/shared/taskTitle.ts](src/shared/taskTitle.ts) | Draws a short work title over each crewmate's model on the home page, drops the model's leading "Claude " there, and adds Settings → Appearance → Crew work titles. The first mate writes the title as `short_title` on a task. [docs/crew-orbits.md](docs/crew-orbits.md), "Crew labels" | The captain asked to see what each crewmate is doing at a glance, and to be able to turn it off |
| [devlog/](devlog/) | His devlog of fork work | Kept with the work it records |
| The time on a stale allowance reading ([pushedQuota.ts](src/core/quota/pushedQuota.ts), [quotaService.ts](src/core/quota/quotaService.ts), [views.ts](src/core/storage/views.ts), checked by [readingTime.bounded.test.ts](src/core/quota/readingTime.bounded.test.ts)) | A carried-forward reading keeps the time it was taken, in `quota.snapshot` and `v_quota_windows_v1`, or has none | Upstream left the time off Antigravity's reading, and its view gave a stale row the time of the refresh, so a panel drew an old reading as if it were new |
| The install check's patch refusal ([check-installed-packages.ts](scripts/check-installed-packages.ts), checked by [check-installed-packages.test.ts](tests/check-installed-packages.test.ts)) | An install fails, naming each copy of a patched package that lacks its patch, and says to run `pnpm install --force` | The pinned pnpm 11.1.2, installing into a folder already installed after a patch changed, left `playwright-core` as published without a word, and Playwright then passed every journey without running it; pnpm 11.24.0 applies the patch |
| Switches for the two sides of the window ([sides.ts](src/renderer/src/app/sides.ts), [docs/renderer.md](docs/renderer.md), "Sides", checked by [sides.test.ts](src/renderer/src/app/stage/sides.test.ts) and [side-switches.spec.ts](tests/e2e/side-switches.spec.ts)) | Settings → Panels turns a side off, and cards and the message box take its room | Upstream keeps equal room on both sides of the window, so hiding panels freed no space |

## The app it builds

The fork's build is upstream's app with upstream's own identity: named Infinitary, bundle id `com.getinfinitary.infinitary`, installed at `/Applications/Infinitary.app`, keeping its saved data in `~/Library/Application Support/infinitary`.
It replaces the stock install and starts from a blank slate: the stock install's data, accounts and sign-ins are set aside, and anything from them is ported over deliberately.
Beside the departures above, it differs from a release in three ways, all made by `go-live.sh` at build time:

- **Upstream's updater is off.** Upstream's build marks the bundle as a copy installed from the disk image (`scripts/mark-mac-installation.mjs`), which turns on its self-installing updater and a daily read of `downloads.getinfinitary.com` that carries an active-day mark. `go-live.sh` removes that mark, so the app reads its installation as unconfirmed: it reads no feed, sends no mark, offers no update and greys out Check for Updates ([src/core/update/updateChecker.ts](src/core/update/updateChecker.ts), `createInstalledUpdateChecker`). Settings → Version then says Infinitary could not confirm how this copy was installed and points at the releases page. The fork's own updater takes its place in a build `go-live.sh` made ([Updating itself](#updating-itself)).
- **Reporting is off with no change.** Diagnostics have no destination in a build from source: their site id is baked in only when `INFINITARY_UMAMI_WEBSITE_ID` is set at build time ([electron.vite.config.ts](electron.vite.config.ts)), and `go-live.sh` never sets it. The Diagnostics switch may still read on; nothing is sent either way.
- **It is signed with his Apple Development certificate**, not Infinitary Labs' Developer ID, with no hardened runtime or entitlements. macOS privacy grants such as the microphone belong to a signature, so the fork asks for them again.

Its version is upstream's newest stable tag under the commit, stamped the way upstream's release workflow stamps it; `package.json`'s own version names no release.

## Going live

`fork/go-live.sh` builds `main` (or `--ref <commit>`) in a fresh clone under `$TMPDIR`, so the checkout it runs from never changes:

1. Run by hand, it refuses when Infinitary runs: any process from `/Applications/Infinitary.app`, the windowless background copy included, or any copy holding the data folder's single-instance lock. It says how to stop the background copy.
2. It installs exactly what upstream's lockfile pins (`pnpm install --frozen-lockfile`), each package checked against the lockfile's integrity hash and nothing resolved fresh. The captain's seven-day wait governs choosing a version, not installing a pinned one.
3. It runs the steps of `package.json`'s `package:mac` in order, packaging with upstream's `electron-builder.yml` as the release workflow does, with electron-builder's signing off.
4. It removes the installation mark, writes `Contents/Resources/fork-build.json` (the commit, the checkout and where the app installs), signs the bundle (`codesign --force --deep --timestamp=none`) and verifies it (`codesign --verify --deep --strict`). `--build-only` stops here, keeps the build folder and prints the app's path; with `--into <folder>` it keeps the app alone, in that folder.
5. It checks again that Infinitary is not running, then:
   - **Over the stock app** (the installed app is not signed with his certificate: the first go-live), it moves the stock app's data folder, whole, to `~/Library/Application Support/infinitary.before-fork-<date>/`, moves the stock app inside that folder, and writes a `SET-ASIDE-NOTE.md` there saying what it is, why and how to go back. Nothing is deleted; it goes on his word. The app goes inside the folder rather than beside the new one in `/Applications`, where macOS could still open it for the bundle id both share.
   - **Over a fork build** (every later go-live), it copies the data folder and the old app, copy-on-write, into `~/Library/Application Support/infinitary.before-go-live-<time>/` with a `NOTE.md`, and keeps the data in place. Saved data only moves forward: once the new build opens it, an older app refuses it, so this copy is the way back. A copy can go once the build it went live with has run a week with no trouble; an update the app installs removes the go-live copies older than a week.
6. It puts the new app in place of the old one and verifies its signature again.

## Updating itself

A build `go-live.sh` installed keeps itself up to date with the local `main` of the checkout it was built from.
The first such build is installed by running `go-live.sh` by hand.
Only the copy at the path it was built to install into updates itself.

- **Building.** The program that runs the crew reads `main` every 30 seconds. When `main` moves past the installed commit, it builds that commit with that commit's own `go-live.sh` into `~/Library/Application Support/infinitary.fork-builds/<commit>/` and posts a macOS notification. Only the newest build is kept. A failed build is not tried again until Check for updates or a newer commit; its `build.log` is in that folder.
- **Installing by itself.** It installs a ready build once two reads 30 seconds apart find nothing working: the first mate idle, no crewmate turn on any computer and no background command. A long-running background command therefore holds it back. It does not look at whether you are typing.
- **Update and restart.** The app's Update and restart installs a ready build at once. Running commands finish first, for up to 2 minutes, as in upstream's update.
- **The swap.** `go-live.sh --self-update` stops the app and its background copy, keeps the copy described in step 5, puts the new app in place and starts what was running. The new build has 60 seconds to say it has opened the saved data. If it does not, the script puts the old app and data back, keeps the failed ones inside the copy, and the app says so.
- **Logs.** `install.log` in the builds folder holds the last install's output.

The first build or install with nobody at the keyboard may wait on a macOS prompt: `codesign` asking to use the certificate (Always Allow lets later builds sign without asking), or permission to replace an app in `/Applications`.

## Checks by day

This rule replaces the wider runs in upstream's instructions for changes made in this fork.
A change runs:

1. `pnpm check:changed`;
2. the tests it added or edited, three times with no retries, and the journeys it edited as [docs/testing.md](docs/testing.md) says;
3. each of those tests once against code it should reject, to see it fail;
4. pictures of each changed view, before and after.

No sweep of importing tests, of a whole directory or of repeated journeys is run for a single change.
The whole suite runs at night, when he asks for it.

## The phone app

`fork/release-phone.sh` puts a commit's iPhone app on his phone through TestFlight, under his own Apple team, the way his T3 Code fork ships T3 Fork.
Upstream's phone (`ios/Infinitary`) is signed by Infinitary Labs' team as `com.getinfinitary.app` and released by their GitHub workflow (`.github/workflows/ios-release.yml`, `scripts/release-phone.sh`), which this fork leaves untouched and never runs.

The fork's phone differs from upstream's only in its identity, which the script gives a fresh clone at build time:

| Part | Upstream | Fork |
| --- | --- | --- |
| Bundle id | `com.getinfinitary.app` | `capytal.phoneapps.infinitary` |
| Parts | `.notifications`, `.widget` | the same, under the fork's id |
| Keychain groups | `Y44V95NP6K.com.getinfinitary.app…` | his team's, under the fork's id |
| Home-screen name | Infinitary | Infinitary Fork |
| App Store Connect | Infinitary | Capytal Infinitary Fork |
| Version | `phone-v*` dispatch | the commit's stable tag |

- **Bundle id and keychain groups.** Every `com.getinfinitary.app` in `ios/` becomes `capytal.phoneapps.infinitary`, and upstream's team id becomes `APPLE_TEAM_ID`, including the push and glance keychain groups the Swift code names with the team in front (`PhonePushSeal.swift`, `PhoneGlance.swift`). The script refuses a copy or an archive that still names either, and checks that the app is signed with every keychain group its code names.
- **Home-screen name.** Each part's `CFBundleDisplayName` becomes Infinitary Fork, so it sits apart from the stock App Store app. Siri's phrases follow it, since they name the app by `applicationName`.
- **Version.** The phone reports the commit's stable tag, the version the fork's desktop build of the same commit reports (0.8.17 at v0.8.17). Its build number comes from the UTC clock, as T3 Fork's does.

Everything else is upstream's build: the same project, scheme and pinned Swift packages, libtailscale built by upstream's `scripts/build-phone-tailscale.sh` and linked as upstream's release links it, and `ITSAppUsesNonExemptEncryption` false, so TestFlight asks no export question.

### Releasing

```bash
fork/release-phone.sh                 # main, archived signed, uploaded
fork/release-phone.sh --ref <commit>  # another commit
fork/release-phone.sh --no-upload     # stop after the signed archive
fork/release-phone.sh --check         # unsigned archive, no account or key
```

It reads the private config the phone-apps repository and the T3 Code fork share, `~/.config/phone-apps/release.env` (team, App Store Connect key id, issuer id and key path), and never prints the key.
It builds in a fresh clone under `$TMPDIR`, so the checkout never changes and every build comes from a commit.
Xcode signs the archive automatically through the App Store Connect key, as upstream's release does, so no Apple ID need be signed into Xcode: it registers the bundle ids with their push capability and makes the profiles, which needs his iPhone registered to the team and the team's Apple Development certificate in the login keychain. The same key exports and uploads, for internal testing only.
It needs Xcode and Go; Go fetches the toolchain libtailscale's `go.mod` names.
Output, the build log and `release.json` go to `~/Library/Developer/phone-apps/infinitary-fork/<build>/`, with one line per upload in the shared `releases.tsv` beside it.

App Store Connect holds the app as Capytal Infinitary Fork, with an internal tester group, Captain, that gets every build.
A build expires in TestFlight 90 days after its upload; the script prints a date to ship a fresh one by.

### What the fork's phone lacks

- **Notifications while it is closed.** Upstream's push relay holds Infinitary Labs' Apple push key, so it reaches only their app. The fork's phone still asks once after joining whether to get a notification for each card, and Turn on goes on to iOS's question; when notifications are on, it posts its push address to upstream's relay at most once an hour and never gets the grant back, so it hands its computer no registration and the computer sends nothing. Nothing reports a failure, and Settings → Devices → Notifications still reads on. Not now keeps its push address off the relay. While the app is open, the in-app notice shows each new card as before.
- **Join links from the camera.** The fork keeps upstream's `infinitary://` link scheme, so the computer's join codes open it. With the stock App Store app installed too, iOS may open a join link in either app; scanning the code from inside Infinitary Fork always joins it.
- **The App Store code.** The computer's Get the app code opens the stock app's App Store page; the fork's phone installs from TestFlight.

## Syncing with upstream

A sync keeps every fork feature: each departure listed above.
If upstream has built its own version of one, the captain decides which version to keep.
