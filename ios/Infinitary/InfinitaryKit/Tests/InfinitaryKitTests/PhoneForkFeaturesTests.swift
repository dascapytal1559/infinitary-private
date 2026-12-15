import Foundation
import Testing
@testable import InfinitaryKit

/// INF-190's approved plan: "Stars are the device's own, saved on it by feature name and never sent", and the page is
/// "grouped by area in the desktop's order" with superseded rows greyed at the bottom.
@Suite struct PhoneForkFeaturesTests {
    /// Data: two of this repository's FORK.md rows, as the computer answers them.
    @Test func keepsTheComputersOrderAndMarksWhatUpstreamSuperseded() throws {
        let answer = try PhoneJSON.read([
            ["area": "Home page", "superseded": false,
             "features": [["name": "Project suns", "summary": "A project takes an icon."]]],
            ["area": "Superseded by upstream", "superseded": true,
             "features": [["name": "Crew work titles", "summary": "Drew a short work title."]]],
        ])
        let areas = PhoneForkArea.list(answer)
        #expect(areas.map(\.area) == ["Home page", "Superseded by upstream"])
        #expect(areas.map(\.superseded) == [false, true])
        #expect(areas.first?.features.first?.summary == "A project takes an icon.")
        #expect(areas.last?.features.map(\.name) == ["Crew work titles"])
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
