import Foundation
import Testing
@testable import InfinitaryKit

/// INF-485's approved plan, part 2. The captain: "I would sometimes open a screen and look at a rule and refer to it and
/// ask you to make changes ... I think it should be automatic". A message sent over the phone's Settings names the page
/// and the item open on it, in the names the desktop sends (`settingsShowSchema` in src/shared/showActions.ts).
struct PhoneOnScreenTests {
    private let rule = PhoneOnScreen.Place(section: "knowledge", page: "Knowledge", item: .init(id: "d:friday-merges", title: "Ask on Fridays"))
    private let tab = PhoneOnScreen.Place(section: "knowledge", page: "Knowledge", item: .init(id: "tab:graph", title: "Graph"))

    /// A Settings card whose Knowledge browser kept `place`, in the shape `placeOf` reads (src/panels/knowledge/place.ts).
    private func kept(_ place: [String: Any]) throws -> PhoneSettingsCard {
        var card = PhoneSettingsCard()
        card.keepKnowledge(try PhoneJSON.read(place))
        return card
    }

    @Test func aMessageCarriesThePageAndTheItemsIdAndNoTitle() {
        #expect(rule.settings == ["section": "knowledge", "item": "d:friday-merges"])
        #expect(PhoneOnScreen.Place(section: "integrations", page: "Integrations", item: nil).settings == ["section": "integrations"])
    }

    /// The computer refuses a whole message over an item past 128 characters, or one of two lines.
    @Test func anItemTheMessageCannotTakeLeavesThePageAlone() {
        func sent(_ id: String) -> [String: String] {
            PhoneOnScreen.Place(section: "projects", page: "Projects", item: .init(id: id, title: "Site")).settings
        }
        #expect(sent(String(repeating: "a", count: 128))["item"]?.count == 128)
        #expect(sent(String(repeating: "a", count: 129)) == ["section": "projects"])
        #expect(sent("two\nlines") == ["section": "projects"])
    }

    /// The plan: this phone's own pages send nothing, and each other page goes by the desktop's id for it.
    @Test func onlyTheComputersSectionsAreNamedAndByTheDesktopsIds() {
        let sent = Dictionary(uniqueKeysWithValues: PhoneSettingsCard.Section.allCases.map { ($0.rawValue, $0.onScreenID) })
        #expect(sent == [
            "computer": "devices", "projects": "projects", "intelligence": "subscriptions", "runbooks": "runbooks",
            "usage": "usage", "automation": "automation", "programs": "jobs-and-programs", "knowledge": "knowledge", "features": "fork", "integrations": "integrations",
            "notifications": nil, "appearance": nil, "approvals": nil, "about": nil,
        ])
    }

    /// The plan: the remove button takes the place off one message, until another page or item is in front.
    @Test func aLabelTakenOffStaysOffForThatMessageAndThatPlaceOnly() {
        var screen = PhoneOnScreen()
        #expect(screen.labelled == nil)
        screen.show(rule)
        #expect(screen.labelled == rule)
        screen.remove()
        #expect(screen.labelled == nil)
        // Settings hidden and shown again at the same rule is the same place.
        screen.show(nil)
        screen.show(rule)
        #expect(screen.labelled == nil)
        screen.show(tab)
        #expect(screen.labelled == tab)
        screen.show(rule)
        #expect(screen.labelled == rule, "Another item was in front in between")
        screen.remove()
        screen.sent()
        #expect(screen.labelled == rule, "The next message names it again")
    }

    /// A message the computer refused comes back to the box as it was sent.
    @Test func aRefusedMessageComesBackWithItsLabelStillOff() {
        var screen = PhoneOnScreen()
        screen.show(rule)
        let named = screen
        screen.sent()
        screen.refused(named)
        #expect(screen.labelled == rule)

        screen.remove()
        let unnamed = screen
        screen.sent()
        screen.refused(unnamed)
        #expect(screen.labelled == nil)

        screen.sent()
        screen.show(tab)
        screen.refused(unnamed)
        #expect(screen.labelled == tab, "Another item came in front while it was going")
    }

    /// The browser draws its list or its inspector under 720 points and both from there, so an iPhone names a rule only
    /// once it is open, and an iPad names the one beside the list.
    @Test func knowledgeNamesWhatItsPageShowsAtItsWidth() throws {
        let selected: [String: Any] = ["tab": "directions", "selection": ["kind": "direction", "id": "friday-merges"], "detail": false]
        #expect(try kept(selected).knowledgeShown(width: 393).item == "tab:directions")
        #expect(try kept(selected).knowledgeShown(width: 719).item == "tab:directions")
        #expect(try kept(selected).knowledgeShown(width: 720).item == "d:friday-merges")
        #expect(try kept(selected.merging(["detail": true]) { $1 }).knowledgeShown(width: 393).item == "d:friday-merges")
        #expect(PhoneSettingsCard().knowledgeShown(width: 1024).item == "tab:directions", "Nothing is open before the browser keeps a place")
    }

    /// The items `selectionItem` names (src/panels/knowledge/place.ts): a claim is its finding, and a link between two
    /// concepts is no entry of its own.
    @Test func knowledgeNamesAnEntryAsTheBrowserWould() throws {
        func item(_ selection: [String: Any]) throws -> String {
            try kept(["tab": "graph", "selection": selection]).knowledgeShown(width: 1024).item
        }
        #expect(try item(["kind": "concept", "id": "c-abc123"]) == "entry:c-abc123")
        #expect(try item(["kind": "finding", "id": "f-abc123", "revision": 2]) == "entry:f-abc123@2")
        #expect(try item(["kind": "connection", "id": "claim:f-abc123"]) == "entry:f-abc123")
        #expect(try item(["kind": "connection", "id": "context:c-abc123:c-def456"]) == "tab:graph")
    }

    @Test func theTitleIsTheComputersAndARuleWithoutOneGoesByItsFirstLine() throws {
        func title(_ answer: [String: Any]) throws -> String? { PhoneKnowledgeOpen.title(in: try PhoneJSON.read(answer)) }
        #expect(try title(["state": "ready", "direction": ["title": "Ask on Fridays", "text": "Do not merge."]]) == "Ask on Fridays")
        #expect(try title(["state": "ready", "direction": ["text": "\nDo not merge on a Friday. \nAsk first."]]) == "Do not merge on a Friday.")
        #expect(try title(["state": "ready", "entry": ["title": "Release review"]]) == "Release review")
        #expect(try title(["state": "missing"]) == nil)
    }
}
