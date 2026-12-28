import Foundation
import Testing
@testable import InfinitaryKit

/// The captain's Approve and build on the phone's own theme: Device, Dark, Light or a built-in color theme, saved on the
/// device and starting on Device, so nobody's app looks different after the update.
struct PhoneLookTests {
    /// A defaults domain of this test's own, removed after it, so the app's real choice is never read or changed.
    private func scratch() -> (UserDefaults, String) {
        let name = "phone-look-tests-\(UUID().uuidString)"
        return (UserDefaults(suiteName: name)!, name)
    }

    @Test func startsOnMatchingTheDevice() {
        let (defaults, name) = scratch()
        defer { defaults.removePersistentDomain(forName: name) }
        #expect(PhoneLook.saved(in: defaults) == .device)
    }

    /// The approved plan's "cards and panels wear the look" on the phone: a computer sends looks only to a phone whose
    /// greeting lists them.
    @MainActor @Test func theGreetingSaysThePhoneReadsAnOwnThemesLook() async throws {
        let computer = PhoneCallTests.Computer(.alpha)
        let session = ReadOnlySession(mac: JoinedMac(addresses: [], pin: String(repeating: "a", count: 43), deviceID: "phone-1", name: "Studio"),
                                      phone: nil, sampleHome: nil, dialer: { computer })
        session.start()
        defer { session.stop() }
        let deadline = ContinuousClock.now + .seconds(20)
        while !computer.greeted {
            try #require(ContinuousClock.now < deadline, "The phone never greeted the computer")
            try await Task.sleep(for: .milliseconds(1))
        }
        #expect(computer.phoneReads.contains("theme-looks"))
    }

    @Test func keepsEachChoiceAcrossReads() {
        let (defaults, name) = scratch()
        defer { defaults.removePersistentDomain(forName: name) }
        for look in PhoneLook.allCases {
            look.save(in: defaults)
            // A fresh reader of the same domain stands in for the next launch.
            #expect(PhoneLook.saved(in: UserDefaults(suiteName: name)!) == look)
        }
    }

    @Test func readsAnUnknownChoiceAsTheDevice() {
        let (defaults, name) = scratch()
        defer { defaults.removePersistentDomain(forName: name) }
        defaults.set("sepia", forKey: PhoneLook.key)
        #expect(PhoneLook.saved(in: defaults) == .device)
    }

    /// Dark and Light as short as the computer's; Device, now the System Light/Dark switch, under the computer's own
    /// name for that switch (INF-128).
    @Test func wordsAreTheCaptainsShortOnes() {
        #expect(PhoneLook.allCases.prefix(3).map(\.words) == ["System Light/Dark", "Dark", "Light"])
    }

    /// INF-128, the phone's part of INF-39's approved plan: Device's light and dark picks are kept beside the theme, so
    /// they survive the next launch and stay while another theme is chosen; one this build cannot read is its plain base.
    @Test func keepsDevicesTwoPicksAcrossLaunches() {
        let (defaults, name) = scratch()
        defer { defaults.removePersistentDomain(forName: name) }
        #expect(PhoneThemePicks.saved(in: defaults) == nil)
        PhoneThemePicks(light: .theme(.rosePineDawn), dark: .own("own-old-terminal")).save(in: defaults)
        PhoneLook.dark.save(in: defaults)
        #expect(defaults.string(forKey: PhoneThemePicks.lightKey) == "rose-pine-dawn")
        #expect(PhoneThemePicks.saved(in: UserDefaults(suiteName: name)!)
            == PhoneThemePicks(light: .theme(.rosePineDawn), dark: .own("own-old-terminal")))
        defaults.set("solarized", forKey: PhoneThemePicks.lightKey)
        defaults.set("device", forKey: PhoneThemePicks.darkKey)
        #expect(PhoneThemePicks.saved(in: defaults) == .plain)
    }

    /// The computer's rule, which the phone keeps: Device wears the light pick in Light and the dark pick in Dark, either
    /// base in either pick and the same theme in both.
    @Test func wearsThePickForTheDevicesMode() {
        let picks = PhoneThemePicks(light: .theme(.dracula), dark: .theme(.dracula))
        #expect(picks.worn(dark: false) == .theme(.dracula))
        #expect(PhoneThemePicks(light: .theme(.oneLight), dark: .theme(.tokyoNight)).worn(dark: true) == .theme(.tokyoNight))
    }

    /// Turning Device on with no picks kept puts the theme worn in its base's pick and leaves the other plain; kept
    /// picks come back whatever was worn since.
    @Test func startingPutsTheWornThemeInItsBasesPick() {
        #expect(PhoneThemePicks.starting(kept: nil, worn: .theme(.dracula), wornDark: true)
            == PhoneThemePicks(light: .light, dark: .theme(.dracula)))
        #expect(PhoneThemePicks.starting(kept: nil, worn: .theme(.rosePineDawn), wornDark: false)
            == PhoneThemePicks(light: .theme(.rosePineDawn), dark: .dark))
        let kept = PhoneThemePicks(light: .theme(.oneLight), dark: .theme(.nightOwl))
        #expect(PhoneThemePicks.starting(kept: kept, worn: .theme(.dracula), wornDark: true) == kept)
        #expect(PhoneThemePicks.starting(kept: nil, worn: .own("own-gone"), wornDark: nil) == .plain)
    }

    /// INF-6888's part 3: the phone offers the built-in themes the computer shipped, under the makers' names the captain
    /// chose, in the computer's order.
    @Test func offersTheBuiltInThemesUnderTheirMakersNames() {
        #expect(PhoneLook.allCases.dropFirst(3).map(\.words) == [
            "Rosé Pine", "Rosé Pine Moon", "Rosé Pine Dawn", "Catppuccin Latte", "Catppuccin Frappé",
            "Catppuccin Macchiato", "Catppuccin Mocha", "One Dark", "One Light", "Dracula", "Night Owl",
            "Night Owl Light", "Tokyo Night",
        ])
    }

    /// The pick is kept under the existing phone-theme key by the id the computer's theme line uses.
    @Test func keepsABuiltInThemeUnderTheComputersId() {
        let (defaults, name) = scratch()
        defer { defaults.removePersistentDomain(forName: name) }
        PhoneLook.theme(.dracula).save(in: defaults)
        #expect(defaults.string(forKey: PhoneLook.key) == "dracula")
        defaults.set("tokyo-night", forKey: PhoneLook.key)
        #expect(PhoneLook.saved(in: defaults) == .theme(.tokyoNight))
    }

    /// Yours on the phone (INF-6888's part 3): a pick of the person's own theme is kept by the computer's `own-` id, and
    /// the last list the computer sent survives the next launch whole. Fixture: the plan trial's old green terminal, as
    /// the computer's own-themes read answers it, cut to three of its tokens, with
    /// a look, which the same launch keeps.
    @Test func keepsAnOwnThemePickAndTheLastListAcrossLaunches() {
        let (defaults, name) = scratch()
        defer { defaults.removePersistentDomain(forName: name) }
        PhoneLook.own("own-old-terminal").save(in: defaults)
        #expect(defaults.string(forKey: PhoneLook.key) == "own-old-terminal")
        #expect(PhoneLook.saved(in: UserDefaults(suiteName: name)!) == .own("own-old-terminal"))
        #expect(PhoneOwnThemes.saved(in: defaults).isEmpty)
        let answer = Data(##"{"themes":[{"id":"own-old-terminal","name":"Old terminal","base":"dark","tokens":{"--bg-0":"#020a03","--accent":"#8dff9c","--line-1":"rgba(131, 202, 141, 0.2)"},"look":{"--corners":"0"}}]}"##.utf8)
        let themes = (try? JSONDecoder().decode(PhoneOwnThemes.Answer.self, from: answer).themes) ?? []
        PhoneOwnThemes.save(["home-a": themes], in: defaults)
        #expect(PhoneOwnThemes.saved(in: UserDefaults(suiteName: name)!) == ["home-a": [PhoneOwnTheme(
            id: "own-old-terminal", name: "Old terminal", base: "dark",
            tokens: ["--bg-0": "#020a03", "--accent": "#8dff9c", "--line-1": "rgba(131, 202, 141, 0.2)"], look: ["--corners": "0"])]])
    }

    /// The captain's choice on the review of own themes on the phone: Yours lists every kept computer's themes, the
    /// computer heard last first, and a theme whose id an earlier list gave once.
    @Test func listsEveryKeptComputersOwnThemesOnce() {
        func theme(_ id: String, _ name: String) -> PhoneOwnTheme { PhoneOwnTheme(id: id, name: name, base: "dark", tokens: [:]) }
        let lists = ["home-a": [theme("own-old-terminal", "Old terminal")],
                     "home-b": [theme("own-solar", "Solar"), theme("own-old-terminal", "Old terminal again")]]
        #expect(PhoneOwnThemes.together(lists, first: "home-b").map(\.name) == ["Solar", "Old terminal again"])
        #expect(PhoneOwnThemes.together(lists, first: "home-a").map(\.name) == ["Old terminal", "Solar"])
    }
}
