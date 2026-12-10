# The phone app on TestFlight as Infinitary Fork

> "we definitely want a test flight build um of the Infinitary Mobile app. Is that available?"

![The New App form on App Store Connect, filled in for Capytal Infinitary Fork](media/2026-12-10-app-store-connect-new-app.png)

## What was built

[fork/release-phone.sh](../fork/release-phone.sh) puts a commit's iPhone app on his phone through internal TestFlight, under his own Apple team, the way his T3 Code fork ships T3 Fork.
Upstream's phone app is signed by Infinitary Labs as `com.getinfinitary.app` and released only from their GitHub workflow, so the fork needed its own way.

The first build went up on 10 Dec 2026:

| Field | Value |
| --- | --- |
| App | Infinitary Fork |
| Bundle id | `capytal.phoneapps.infinitary` |
| Version | 0.8.17 |
| Build | 20261210.90752 |
| Commit | `fbfcd51bcc87` |
| Expires | 10 Mar 2027 |

App Store Connect holds it as Capytal Infinitary Fork, with the internal group Captain, which gets every build.

## Choices

- **No upstream file changes.** The script gives a fresh clone the fork's identity at build time: the bundle id, his team's keychain groups and the home-screen name. Merging upstream's stable tags never conflicts, and the script refuses a build that still names upstream's identity, in the source or in the compiled app.
- **Signing through the App Store Connect key.** T3 Fork's archive signs through the Apple ID signed into Xcode, but Xcode on this Mac has no Apple ID now. The key signs as upstream's own release does, registers the bundle id with push, and works from a background job too.
- **Version 0.8.17.** The phone reports the stable tag of its commit, the same version the fork's desktop build reports. Upstream's last phone tag, 0.28.0, is 85 phone commits older than this code.
- **Upstream's Tailscale-in-the-app stays.** The build embeds libtailscale exactly as upstream's release does.

## What the phone lacks

- No notifications while it is closed: upstream's push relay holds Infinitary Labs' Apple key and reaches only their app. The phone still offers to turn them on and its setting reads on, but nothing arrives. Cards still show in the app while it is open.
- With the stock App Store app also installed, a join code opened from the Camera may land in either app; scanning from inside Infinitary Fork always joins it.

## Evidence

- The signed archive passed the script's checks: every part under `capytal.phoneapps.infinitary`, version and build stamped, nothing compiled in naming `com.getinfinitary.app` or upstream's team, and the app signed with each keychain group its code names plus push.
- App Store Connect reports the build `VALID`, internal state `IN_BETA_TESTING`, in the Captain group, with his invitation sent.
- The record was made on App Store Connect's website by driving his Chrome with Cua's desktop driver, since Apple's API cannot create apps.
