import Foundation

/// INF-330's approved plan, part phone-card (docs/ios.md, "Settings on Home"): the phone's Settings is one card on Home,
/// above the message box, so the box stays usable while Settings is read. Every door puts up this one card or moves it
/// to the page it names, the minus takes it off Home, and it keeps its page and scroll place while the app runs. It is
/// held on this device only, never saved or sent to the computer.
public struct PhoneSettingsCard: Sendable, Equatable {
    /// Settings' sections in the list's order: the computer's under First mate, then this device's own.
    /// INF-570's approved plan, the captain's bottom-gap: the registry pages stand last under First mate, as they stand
    /// last in the desktop's tab column (`REGISTRY_SECTIONS` in src/renderer/src/settings/forkSettings.tsx).
    public enum Section: String, CaseIterable, Sendable {
        case computer, projects, intelligence, usage, integrations, runbooks, automation, programs, knowledge, features
        case notifications, appearance, approvals, about

        public var side: Side {
            switch self {
            case .computer, .projects, .intelligence, .usage, .integrations, .runbooks, .automation, .programs, .knowledge, .features: .computer
            case .notifications, .appearance, .approvals, .about: .phone
            }
        }

        /// One of the registry pages, which the list draws in a box of their own, with no header.
        public var registry: Bool {
            switch self {
            case .runbooks, .automation, .programs, .knowledge, .features: true
            default: false
            }
        }
    }

    /// Whose settings the list shows: the computer's, under the switch's First mate, or this device's own.
    public enum Side: Hashable, Sendable { case computer, phone }

    /// A page opened inside a section: an automation, its review, a project, a program, a runbook, a feature.
    public enum Page: Hashable, Sendable {
        case rule(String), review(String), project(String), program(String), runbook(String), feature(String)
    }

    /// What a door asks of Settings.
    public enum Ask: Equatable, Sendable {
        /// The gear and Command-Comma: the card where it was, or its list once it is already in front.
        case settings
        /// Command-I and the reach line: Your computer.
        case computer
        /// A panel's link (`point.openSettings`): a section, and the page or Knowledge item it names.
        case place(PhoneSettingsPlace)
    }

    /// Whether the card is on Home.
    public private(set) var up = false
    /// Counts the asks while the app runs, so Home brings the card to the front at each one, even for the same place.
    public private(set) var asks = 0
    /// The section shown, or nil for the list.
    public var section: Section?
    /// The pages opened inside the section, outermost first.
    public var path: [Page] = []
    /// The side the list shows; a page opened on the other side shows its own side on Back.
    public var side: Side = .computer
    /// The row the keyboard's ring rests on, which is the section last opened.
    public var lastSection: Section = .computer
    /// Each page's scroll place in points from its top, by `scrollKey`, kept past the minus.
    public var scrolls: [String: Double] = [:]
    /// Where the Knowledge page's browser was, as it last kept it (`card.keep`), starting where the Mac's Settings →
    /// Knowledge opens (`KEPT` in src/renderer/src/settings/KnowledgeTab.tsx).
    public var knowledgeKept = PhoneJSON.object(["tab": .string("directions"), "scope": .string("all")])
    /// Every ask a Knowledge link made while the app runs: the browser answers an ask only past the revision its kept
    /// place last answered, so the page born again after the minus starts at this count, never at 1.
    public private(set) var knowledgeAsks = 0
    /// The rule, tab or entry the last Knowledge link named (`d:<id>`, `tab:<tab>`, `entry:<id>[@revision]`).
    public private(set) var knowledgeItem: String?

    public init() {}

    /// A door's ask: the card comes to the front of Home, at the place asked. `inFront` says whether Home already shows
    /// the card, where the gear goes to its list, as Command-Comma did from any page of the sheet it replaces.
    public mutating func ask(_ ask: Ask, inFront: Bool) {
        let wasUp = up
        up = true
        asks += 1
        switch ask {
        case .settings:
            if wasUp && inFront { section = nil; path = [] }
        case .computer:
            open(.computer)
        case .place(let place):
            guard let opening = Section(rawValue: place.section.rawValue) else { return }
            open(opening)
            switch place.detail {
            case .rule(let id): open(.rule(id))
            case .project(let id): open(.project(id))
            case .program(let id): open(.program(id))
            case .knowledge(let item): knowledgeAsks += 1; knowledgeItem = item
            case nil: if opening == .knowledge { knowledgeAsks += 1; knowledgeItem = nil }
            }
        }
    }

    /// The minus: the card leaves Home and keeps its place for the next ask.
    public mutating func hide() { up = false }

    /// Opens a section at its top, on its own side, with the keyboard's ring on its row.
    public mutating func open(_ section: Section) {
        lastSection = section
        side = section.side
        path = []
        self.section = section
    }

    /// Opens a page in the shown section, in place of the pages open, or over them (a rule's review over the rule).
    public mutating func open(_ page: Page, over: Bool = false) {
        path = over ? path + [page] : [page]
    }

    /// The Knowledge page's browser kept its place.
    public mutating func keepKnowledge(_ kept: PhoneJSON) { knowledgeKept = kept }

    /// Whether the Knowledge page shows one rule or entry in place of its list, with a Back of its own (`detail` in
    /// src/panels/knowledge/place.ts, set only where the page is too narrow for both).
    public var knowledgeOpen: Bool { knowledgeKept["detail"] == .bool(true) }

    /// The Knowledge panel's card its manifest declares, the browser (src/panels/knowledge/manifest.json).
    public static let knowledgeView = "browser"

    /// The Knowledge panel's browser card as the Knowledge page draws it, inside this card and never on Home of its
    /// own: the last link's item as its data, the asks counted so far as its revision, and the place it last kept. Nil
    /// while the computer's Knowledge panel declares no browser card.
    public func knowledgePage(_ panel: PhonePanel, title: String) -> PhonePanelCardEntry? {
        guard let declared = panel.cards?[Self.knowledgeView], panel.cardViews?.contains(declared.view) == true else { return nil }
        return PhonePanelCardEntry(panel: panel.id, id: "settings", view: declared.view, title: title,
                                   width: declared.width ?? PhonePanelWords.defaultCardWidth, height: "fill",
                                   data: knowledgeItem.map { .object(["item": .string($0)]) } ?? .null,
                                   revision: knowledgeAsks, kept: knowledgeKept)
    }

    /// The page shown, as its scroll place is kept: the list, a section, or the deepest page open in it.
    public var scrollKey: String {
        guard let section else { return "list" }
        switch path.last {
        case .rule(let id)?: return "\(section.rawValue)/rule/\(id)"
        case .review(let id)?: return "\(section.rawValue)/review/\(id)"
        case .project(let id)?: return "\(section.rawValue)/project/\(id)"
        case .program(let id)?: return "\(section.rawValue)/program/\(id)"
        case .runbook(let id)?: return "\(section.rawValue)/runbook/\(id)"
        case .feature(let id)?: return "\(section.rawValue)/feature/\(id)"
        case nil: return section.rawValue
        }
    }
}
