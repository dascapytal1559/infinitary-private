import Foundation
import Testing
@testable import InfinitaryKit

/// INF-190's approved plan: "Stars are the device's own, saved on it by feature name and never sent", and the page is
/// "grouped by area in the desktop's order" with superseded rows greyed at the bottom.
@Suite struct PhoneForkFeaturesTests {
    /// Data: two of this repository's FORK.md rows, as the computer answers them, through the phone's copy of the
    /// computer's own row rules (`SettingsWords.generated.js`).
    @MainActor @Test func keepsTheComputersOrderAndMarksWhatUpstreamSuperseded() throws {
        let app = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent().appending(path: "InfinitaryApp")
        let words = try #require(PhoneSettingsWords(script: try String(contentsOf: app.appending(path: "SettingsWords.generated.js"), encoding: .utf8)))
        let answer = try PhoneJSON.read([
            ["area": "Home page", "superseded": false,
             "features": [["id": "project-suns", "name": "Project suns", "summary": "A project takes an icon."]]],
            ["area": "Superseded by upstream", "superseded": true,
             "features": [["id": "crew-work-titles", "name": "Crew work titles", "summary": "Drew a short work title."]]],
        ])
        let page = try words.page("features", ["areas": answer, "find": .string("")], as: PhoneFeaturesPage.self)
        #expect(page.listed.map(\.label) == ["Home page", "Superseded by upstream"])
        #expect(page.listed.map(\.quiet) == [false, true])
        #expect(page.listed.last?.rows.map(\.name) == ["Crew work titles"])
        let feature = try words.page("feature", ["areas": answer, "id": .string("project-suns")], as: PhoneFeaturePage.Answer.self).feature
        #expect(feature?.words == "A project takes an icon.")
        #expect(feature?.item == "project-suns")
    }

    @Test func aStarSurvivesARelaunchAndASecondPressTakesItBack() throws {
        let suite = "PhoneForkFeaturesTests-\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        #expect(PhoneForkStars.saved(in: defaults).isEmpty)
        #expect(PhoneForkStars.toggle("Project suns", in: defaults) == ["Project suns"])
        _ = PhoneForkStars.toggle("Crew work titles", in: defaults)
        #expect(PhoneForkStars.saved(in: try #require(UserDefaults(suiteName: suite))) == ["Crew work titles", "Project suns"])
        #expect(PhoneForkStars.toggle("Project suns", in: defaults) == ["Crew work titles"])
        #expect(PhoneForkStars.saved(in: try #require(UserDefaults(suiteName: suite))) == ["Crew work titles"])
    }
}
