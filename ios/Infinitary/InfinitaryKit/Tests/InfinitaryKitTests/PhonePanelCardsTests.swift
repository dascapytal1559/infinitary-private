import Foundation
import Testing
@testable import InfinitaryKit

/// INF-3830 piece 3 (done when: "A panel's title-row buttons draw beside its fold and work" and "A card a panel puts up
/// shows on Home"): the phone keeps the desktop's rules for a panel's header buttons and its cards
/// (src/renderer/src/plugins/PanelHeaderButtons.tsx, src/renderer/src/app/stackActions.ts `emitPanelCard`).
struct PhonePanelCardsTests {
    /// A panel as the computer lists it (`inf:plugins:personal:list`), with the manifest keys a desk panel declares.
    private func desk() throws -> PhonePanel {
        let snapshot = try PhoneJSON.read([
            "extensions": [[
                "id": "desk", "source": "personal", "by": NSNull(), "title": "Desk",
                "placement": ["x": "right", "y": "top"], "order": 100, "size": "content", "present": true, "ownPresence": false,
                "moves": false, "running": false, "reads": ["tasks.board"], "sql": [], "panel": NSNull(),
                "frame": ["version": "0123456789abcdef"], "cardViews": ["note"],
                "cards": ["today": ["view": "note", "title": "Today", "data": ["day": "today"]],
                          "stray": ["view": "missing", "title": "Stray"]],
                "header": [["id": "today", "icon": "note", "label": "Open today", "emits": "today"],
                           ["id": "find", "icon": "search", "label": "Find"]],
                "commands": [], "server": NSNull(), "error": NSNull(),
            ]],
        ] as [String: Any])
        return try #require(PhonePanelList.decode(snapshot).first)
    }

    private func card(_ fields: [String: Any]) throws -> PhoneJSON { try PhoneJSON.read(fields) }

    @Test func aButtonThatAsksShowsOnlyWhileThePanelShowsItsBody() throws {
        let panel = try desk()
        #expect(panel.headerButtons(folded: false).map(\.id) == ["today", "find"])
        #expect(panel.headerButtons(folded: true).map(\.id) == ["today"])
    }

    @Test func everyHeaderIconTheDesktopOffersHasASymbol() {
        for icon in PhonePanelWords.headerIcons { #expect(PhonePanelHeaderButton.symbols[icon] != nil, "\(icon)") }
    }

    @Test func aHeaderButtonPutsUpItsNamedCardAtTheFrontOnce() throws {
        let panel = try desk()
        var cards = PhonePanelCards()
        let first = cards.emitNamed(panel, name: "today", data: nil)
        #expect(first == "panel-card:desk/today")
        #expect(cards.entries.first?.data == .object(["day": .string("today")]))
        #expect(cards.unread.isEmpty)
        // A second press brings the same card forward, heard as one more time it was put up.
        _ = cards.emitNamed(panel, name: "today", data: .string("again"))
        #expect(cards.entries.count == 1)
        #expect(cards.entries.first?.revision == 2)
        #expect(cards.entries.first?.data == .string("again"))
        #expect(cards.emitNamed(panel, name: "stray", data: nil) == nil)
    }

    @Test func aCardPutUpWithoutTheCaptainsTapWaitsMarkedNew() throws {
        var cards = PhonePanelCards()
        let asked = try cards.emit(panel: "desk", card(["view": "note", "title": "Asked"]), front: true)
        #expect(asked == .up(id: "card-1", show: true))
        let behind = try cards.emit(panel: "desk", card(["view": "note", "title": "Behind"]), front: false)
        #expect(behind == .up(id: "card-2", show: false))
        #expect(cards.unread == ["panel-card:desk/card-2"])
        cards.seen("panel-card:desk/card-2")
        #expect(cards.unread.isEmpty)
    }

    @Test func aRevisionKeepsItsPlaceAndCountsAnotherTimeUp() throws {
        var cards = PhonePanelCards()
        _ = try cards.emit(panel: "desk", card(["id": "a", "view": "note", "title": "A"]), front: true)
        _ = try cards.emit(panel: "desk", card(["id": "b", "view": "note", "title": "B"]), front: true)
        cards.keep(panel: "desk", id: "a", .object(["scroll": .number(120)]))
        _ = try cards.emit(panel: "desk", card(["id": "a", "view": "note", "title": "A again", "data": ["n": 2]]), front: false)
        #expect(cards.entries.map(\.id) == ["a", "b"])
        let revised = try #require(cards.entries.first)
        #expect(revised.revision == 2 && revised.title == "A again")
        #expect(revised.kept == .object(["scroll": .number(120)]))
        #expect(revised.state == .object(["data": .object(["n": .number(2)]), "kept": .object(["scroll": .number(120)]),
                                          "revision": .number(2)]))
        // A revision behind the card being read is not new again.
        #expect(cards.unread.isEmpty)
        #expect(cards.open(panel: "desk", shown: "panel-card:desk/b").list.map { $0["id"].text } == ["b", "a"])
        #expect(cards.open(panel: "desk", shown: "panel-card:desk/b").list.first?["shown"] == .bool(true))
    }

    @Test func aPanelHasAtMostTheDesktopsOpenCards() throws {
        var cards = PhonePanelCards()
        for _ in 0..<PhonePanelWords.openCardsMax { _ = try cards.emit(panel: "desk", card(["view": "note", "title": "N"]), front: false) }
        #expect(throws: PhoneRequestError.self) { try cards.emit(panel: "desk", card(["view": "note", "title": "One more"]), front: false) }
        // Another panel, and a revision of an open card, are still allowed.
        _ = try cards.emit(panel: "other", card(["view": "note", "title": "Other"]), front: false)
        _ = try cards.emit(panel: "desk", card(["id": "card-1", "view": "note", "title": "Revised"]), front: false)
    }

    @Test func closingAndAPanelLeavingTakeItsCards() throws {
        var cards = PhonePanelCards()
        _ = try cards.emit(panel: "desk", card(["id": "a", "view": "note", "title": "A"]), front: false)
        _ = try cards.emit(panel: "desk", card(["id": "b", "view": "note", "title": "B"]), front: false)
        _ = try cards.emit(panel: "gone", card(["id": "c", "view": "note", "title": "C"]), front: false)
        cards.close(panel: "desk", id: "a")
        #expect(cards.entries.map(\.entryID) == ["panel-card:desk/b", "panel-card:gone/c"])
        cards.keepOnly(panels: ["desk"])
        #expect(cards.entries.map(\.entryID) == ["panel-card:desk/b"])
        #expect(cards.unread == ["panel-card:desk/b"])
    }

    /// The Knowledge panel as the computer lists it among the app's own panels, with the browser card its manifest
    /// declares (src/panels/knowledge/manifest.json).
    private func knowledge() throws -> PhonePanel {
        let snapshot = try PhoneJSON.read([
            "extensions": [[
                "id": "knowledge", "source": "app", "by": NSNull(), "title": "Knowledge",
                "placement": ["x": "right", "y": "bottom"], "order": 20, "size": "content", "present": true, "ownPresence": true,
                "moves": false, "running": false, "reads": ["knowledge.directions"], "sql": [], "panel": NSNull(),
                "frame": ["version": "89abcdef01234567"], "cardViews": ["browser"],
                "cards": ["browser": ["view": "browser", "title": "Knowledge", "width": "wide", "height": "fill"]],
                "header": [["id": "open", "icon": "open", "label": "Open Knowledge"]],
                "commands": [], "server": NSNull(), "error": NSNull(),
            ]],
        ] as [String: Any])
        return try #require(PhonePanelList.decode(snapshot).first)
    }

    /// INF-296's approved plan (the captain: "When i open knowledge on phone i wanna see it as a card, so i can still use
    /// firstmates input box"): a tap on a rule puts Knowledge up as one card at the front of Home, a later tap moves that
    /// card, and its place outlives the minus.
    @Test func knowledgeIsOneCardThatEachTapMovesAndThatKeepsItsPlace() throws {
        let panel = try knowledge()
        var cards = PhonePanelCards()
        let place = PhoneJSON.object(["tab": .string("directions"), "scope": .string("all")])
        let first = cards.showKnowledge(panel, title: "Wissen", item: "d:friday-merges", revision: 1, kept: place)
        #expect(first == "panel-card:knowledge/browser")
        let opened = try #require(cards.entries.first)
        #expect(opened.view == "browser" && opened.title == "Wissen" && opened.width == "wide" && opened.height == "fill")
        #expect(opened.data == .object(["item": .string("d:friday-merges")]))
        #expect(opened.revision == 1 && opened.kept == place)
        #expect(cards.unread.isEmpty)

        let moved = PhoneJSON.object(["tab": .string("directions"), "answered": .number(1)])
        cards.keep(panel: "knowledge", id: "browser", moved)
        #expect(cards.showKnowledge(panel, title: "Wissen", item: "tab:graph", revision: 2, kept: moved) == first)
        #expect(cards.entries.count == 1)
        #expect(cards.entries.first?.data == .object(["item": .string("tab:graph")]))
        #expect(cards.entries.first?.revision == 2)

        // After the minus, the card put up again asks past the revision its kept place answered, from that place.
        cards.close(panel: "knowledge", id: "browser")
        #expect(cards.showKnowledge(panel, title: "Wissen", item: nil, revision: 3, kept: moved) == first)
        #expect(cards.entries.first?.revision == 3)
        #expect(cards.entries.first?.kept == moved)
        #expect(cards.entries.first?.data == .null)

        #expect(cards.showKnowledge(try desk(), title: "Wissen", item: nil, revision: 4, kept: place) == nil, "A panel with no browser card")
    }
}
