import Foundation
import Testing
@testable import InfinitaryKit

/// INF-190's approved plan: the page is "grouped by area in the desktop's order" with superseded rows greyed at the
/// bottom. Data: two of this repository's FORK.md rows, as the computer answers them, through the phone's copy of the
/// computer's own row rules (`SettingsWords.generated.js`).
@Suite struct PhoneForkFeaturesTests {
    @MainActor static func words() throws -> PhoneSettingsWords {
        let app = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent().appending(path: "InfinitaryApp")
        return try #require(PhoneSettingsWords(script: try String(contentsOf: app.appending(path: "SettingsWords.generated.js"), encoding: .utf8)))
    }

    @MainActor @Test func keepsTheComputersOrderAndMarksWhatUpstreamSuperseded() throws {
        let words = try Self.words()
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

    /// INF-589's design pass, row 39, which the captain chose: "The phone shows and sets the computer's stars. A star
    /// set anywhere shows everywhere." The phone keeps no star of its own: it draws the ones the computer answers.
    @MainActor @Test func drawsTheComputersStarsAndOffersNoneWhereTheComputerSendsNone() throws {
        let words = try Self.words()
        let answer = try PhoneJSON.read([
            ["area": "Home page", "superseded": false, "features": [
                ["id": "project-suns", "name": "Project suns", "summary": "A project takes an icon.", "starred": true],
                ["id": "crew-motion", "name": "Crew motion", "summary": "The crew moves.", "starred": false],
            ]],
        ])
        let page = try words.page("features", ["areas": answer, "find": .string("")], as: PhoneFeaturesPage.self)
        #expect(page.listed.first?.rows.map(\.starred) == [true, nil])
        let suns = try words.page("feature", ["areas": answer, "id": .string("project-suns")], as: PhoneFeaturePage.Answer.self).feature
        #expect(suns?.starred == true)
        let motion = try words.page("feature", ["areas": answer, "id": .string("crew-motion")], as: PhoneFeaturePage.Answer.self).feature
        #expect(motion?.starred == false)
        let older = try PhoneJSON.read([
            ["area": "Home page", "superseded": false,
             "features": [["id": "project-suns", "name": "Project suns", "summary": "A project takes an icon."]]],
        ])
        let unstarred = try words.page("feature", ["areas": older, "id": .string("project-suns")], as: PhoneFeaturePage.Answer.self).feature
        #expect(unstarred != nil && unstarred?.starred == nil)
    }
}
