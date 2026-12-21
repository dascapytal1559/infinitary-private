import Foundation
import Testing
@testable import InfinitaryKit

/// INF-330's approved plan, part phone-card. The captain: "The thing that's really important is to be able to look over
/// the settings and still have the input box ... put the entire settings on a card so everything can remain as where
/// they are". Every door puts up the one Settings card or moves it, the minus hides it, and it keeps its place.
struct PhoneSettingsCardTests {
    /// The Knowledge panel as the computer lists it among the app's own panels, with the browser card its manifest
    /// declares (src/panels/knowledge/manifest.json).
    private func knowledge(cardViews: [String] = ["browser"]) throws -> PhonePanel {
        let snapshot = try PhoneJSON.read([
            "extensions": [[
                "id": "knowledge", "source": "app", "by": NSNull(), "title": "Knowledge",
                "placement": ["x": "right", "y": "bottom"], "order": 20, "size": "content", "present": true, "ownPresence": true,
                "moves": false, "running": false, "reads": ["knowledge.directions"], "sql": [], "panel": NSNull(),
                "frame": ["version": "89abcdef01234567"], "cardViews": cardViews,
                "cards": ["browser": ["view": "browser", "title": "Knowledge", "width": "wide", "height": "fill"]],
                "header": [["id": "open", "icon": "open", "label": "Open Knowledge"]],
                "commands": [], "server": NSNull(), "error": NSNull(),
            ]],
        ] as [String: Any])
        return try #require(PhonePanelList.decode(snapshot).first)
    }

    /// A panel link's place, by the desktop's section id and item (`point.openSettings`).
    private func place(_ section: String, _ item: String?) throws -> PhoneSettingsPlace {
        try #require(PhoneSettingsPlace(section: section, item: item))
    }

    @Test func eachDoorPutsUpTheOneCardAndASecondAskMovesItToThePageAsked() throws {
        var card = PhoneSettingsCard()
        #expect(!card.up)
        card.ask(.settings, inFront: false)
        #expect(card.up && card.section == nil && card.asks == 1)

        card.ask(.place(try place("automation", "friday-merges")), inFront: true)
        #expect(card.up && card.asks == 2)
        #expect(card.section == .automation && card.path == [.rule("friday-merges")])
        #expect(card.scrollKey == "automation/rule/friday-merges")

        card.ask(.computer, inFront: true)
        #expect(card.section == .computer && card.path.isEmpty && card.asks == 3)

        // A page of this device's own opens on its side of the switch, with the keyboard's ring on its row.
        card.open(.appearance)
        #expect(card.side == .phone && card.lastSection == .appearance)
    }

    @Test func theMinusKeepsThePageAndScrollAndTheGearBringsThemBack() throws {
        var card = PhoneSettingsCard()
        card.ask(.place(try place("projects", "site")), inFront: false)
        card.scrolls[card.scrollKey] = 240
        card.hide()
        #expect(!card.up)

        card.ask(.settings, inFront: false)
        #expect(card.up && card.section == .projects && card.path == [.project("site")])
        #expect(card.scrolls[card.scrollKey] == 240)

        // The gear with the card already in front goes to the list, as Command-Comma did inside the sheet.
        card.ask(.settings, inFront: true)
        #expect(card.section == nil && card.path.isEmpty && card.scrollKey == "list")
        #expect(card.scrolls["projects/project/site"] == 240)
    }

    @Test func aReviewOpensOverItsRuleAndBackReturnsToTheRule() throws {
        var card = PhoneSettingsCard()
        card.ask(.place(try place("automation", "nightly")), inFront: false)
        card.open(.review("nightly"), over: true)
        #expect(card.path == [.rule("nightly"), .review("nightly")] && card.scrollKey == "automation/review/nightly")
        card.path.removeLast()
        #expect(card.scrollKey == "automation/rule/nightly")
    }

    /// INF-489's approved plan, part iphone-programs: a row opens one page and Back returns to the list where it was.
    @Test func aProgramOpensItsOwnPageAndTheListKeepsItsScroll() {
        var card = PhoneSettingsCard()
        card.open(.programs)
        card.scrolls[card.scrollKey] = 320
        card.open(.program("docker:jellyfin@nas"))
        #expect(card.section == .programs && card.scrolls[card.scrollKey] == nil)
        card.path.removeLast()
        #expect(card.scrolls[card.scrollKey] == 320)
    }

    /// INF-296's approved plan carried into the card: a Knowledge tap opens the card's Knowledge page with the item, each
    /// tap counts as an ask past the revision the browser's kept place last answered, and that place outlives the minus.
    @Test func knowledgeLinksOpenTheKnowledgePageWithTheItemAndItsKeptPlace() throws {
        let panel = try knowledge()
        var card = PhoneSettingsCard()
        card.ask(.place(try place("knowledge", "d:friday-merges")), inFront: false)
        #expect(card.section == .knowledge)
        let first = try #require(card.knowledgePage(panel, title: "Wissen"))
        #expect(first.panel == "knowledge" && first.view == "browser" && first.title == "Wissen")
        #expect(first.width == "wide" && first.height == "fill")
        #expect(first.data == .object(["item": .string("d:friday-merges")]))
        #expect(first.revision == 1)
        #expect(first.kept == .object(["tab": .string("directions"), "scope": .string("all")]))

        let moved = PhoneJSON.object(["tab": .string("directions"), "answered": .number(1)])
        card.keepKnowledge(moved)
        card.hide()
        card.ask(.place(try place("knowledge", nil)), inFront: false)
        let again = try #require(card.knowledgePage(panel, title: "Wissen"))
        #expect(again.revision == 2 && again.kept == moved && again.data == .null)

        // The gear brings the page back where it was without asking the browser anything new.
        card.hide()
        card.ask(.settings, inFront: false)
        #expect(card.knowledgePage(panel, title: "Wissen")?.revision == 2)

        #expect(card.knowledgePage(try knowledge(cardViews: []), title: "Wissen") == nil, "A panel that declares no browser card")
    }

    /// The Settings card is the phone's own, as a panel's card is: the computer never hears of it, so a throw never
    /// puts it aside there or answers it, and it waits on nothing.
    @Test func aThrowOnTheSettingsCardDecidesNothing() {
        let settings = PhoneCard.settingsCard(title: "Settings")
        #expect(settings.id == PhoneCard.settingsCardID)
        let state = PhoneSwipeCardState()
        #expect(PhoneSwipeDecision.resolve(settings, side: .towardOther, state: state) == .resist(.unavailable))
        #expect(PhoneSwipeDecision.resolve(settings, side: .towardMain, state: state) == .resist(.unavailable))
        #expect(PhoneSwipeWait.of(settings, state, inReach: false) == nil)
    }
}
