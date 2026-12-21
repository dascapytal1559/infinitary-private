import Foundation

/// What the Settings card has in front of the message box (docs/composer.md, "What is on screen"): its page and the one
/// item open on it, so a message can say "this rule" and be understood. The names are for the label in the box; a message
/// carries the page and the item's id alone, in the desktop's names (`src/renderer/src/app/onScreen.ts`).
public struct PhoneOnScreen: Sendable, Equatable {
    /// The item open on the page, by the id `show-settings` opens it with, and what the page calls it.
    public struct Item: Sendable, Equatable {
        public let id: String
        public let title: String
        public init(id: String, title: String) { self.id = id; self.title = title }
    }

    public struct Place: Sendable, Equatable {
        /// The desktop's id for the page, and its name on this device.
        public let section: String
        public let page: String
        public let item: Item?

        public init(section: String, page: String, item: Item?) {
            self.section = section; self.page = page; self.item = item
        }

        var key: [String] { [section] + (item.map { [$0.id] } ?? []) }

        /// The label's words.
        public var label: String {
            item.map { PhoneMessages.composerOnScreenItem(page: page, title: $0.title) } ?? PhoneMessages.composerOnScreen(page: page)
        }

        /// What a message carries: an id past what the message takes would have the whole message refused, so it goes
        /// without one.
        public var settings: [String: String] {
            guard let id = item?.id, (1...128).contains(id.utf16.count), !id.contains(where: \.isNewline) else { return ["section": section] }
            return ["section": section, "item": id]
        }
    }

    private var place: Place?
    /// The place whose label was taken off this message.
    private var removed: [String]?

    public init() {}

    /// What the label names and a message sent now carries: nil with nothing in front, or its label taken off.
    public var labelled: Place? { place.flatMap { $0.key == removed ? nil : $0 } }

    /// The page in front now. A label taken off stays off until another page or item is in front.
    public mutating func show(_ now: Place?) {
        place = now
        if let now, now.key != removed { removed = nil }
    }

    /// Takes the label off this message.
    public mutating func remove() { removed = place?.key }

    /// The message went: the next one names the place again.
    public mutating func sent() { removed = nil }

    /// The computer refused the message sent from `before`: it comes back as it was, a label taken off still off.
    public mutating func refused(_ before: PhoneOnScreen) {
        if removed == nil, let was = before.removed, was == place?.key { removed = was }
    }
}

public extension PhoneSettingsCard.Section {
    /// The desktop's id for the section a message names (`SETTINGS_SECTION_NAMES` in src/shared/showActions.ts), or nil
    /// for this device's own, whose settings the computer does not hold.
    var onScreenID: String? {
        switch self {
        case .computer: "devices"
        case .intelligence: "subscriptions"
        case .programs: "jobs-and-programs"
        case .features: "fork"
        case .projects, .runbooks, .usage, .automation, .knowledge, .integrations: rawValue
        case .notifications, .appearance, .approvals, .about: nil
        }
    }
}

/// What the Knowledge page shows, by the browser's own rules (`selectionItem` in src/panels/knowledge/place.ts): the rule,
/// concept or finding its inspector holds, else its tab.
public enum PhoneKnowledgeOpen: Hashable, Sendable {
    case tab(String)
    case direction(String)
    case entry(String, revision: Int?)

    /// The width in points under which the browser draws its list or its inspector, never both (`NARROW_PX` in
    /// src/panels/knowledge/cards/browser.tsx).
    public static let sideBySide = 720.0

    /// The item that opens Settings → Knowledge here.
    public var item: String {
        switch self {
        case .tab(let tab): "tab:\(tab)"
        case .direction(let id): "d:\(id)"
        case .entry(let id, let revision): "entry:\(id)" + (revision.map { "@\($0)" } ?? "")
        }
    }

    /// The read that holds what the page calls it, as its inspector asks; a tab's name is the app's own word.
    public var read: (channel: PhonePanelRequest, args: [PhoneJSON])? {
        switch self {
        case .tab: nil
        case .direction(let id): (.knowledgeDirection, [.object(["id": .string(id)])])
        case .entry(let id, let revision):
            (.knowledgeEntry, [.object(["id": .string(id)].merging(revision.map { ["revision": .number(Double($0))] } ?? [:]) { $1 })])
        }
    }

    /// The title that read answers: a rule saved without one is named by its first line (`directionTitle` in
    /// src/panels/knowledge/words.ts). Nil for one the computer no longer holds.
    public static func title(in answer: PhoneJSON) -> String? {
        guard answer["state"].text == "ready" else { return nil }
        if let title = answer["entry"]["title"].text ?? answer["direction"]["title"].text { return title }
        return answer["direction"]["text"].text?.trimmingCharacters(in: .whitespacesAndNewlines)
            .split(separator: "\n", omittingEmptySubsequences: false).first.map { $0.trimmingCharacters(in: .whitespaces) }
    }

    /// The word the page's own tab carries.
    public var tabWord: String? {
        guard case .tab(let tab) = self else { return nil }
        return switch tab {
        case "directions": PhoneMessages.knowledgePanelTabDirections()
        case "concepts": PhoneMessages.knowledgePanelTabConcepts()
        case "findings": PhoneMessages.knowledgePanelTabFindings()
        default: PhoneMessages.knowledgePanelTabGraph()
        }
    }
}

public extension PhoneSettingsCard {
    /// What the Knowledge page shows at its kept place, on a page `width` points wide.
    func knowledgeShown(width: Double) -> PhoneKnowledgeOpen {
        let kept = knowledgeKept["tab"].text ?? ""
        let tab = PhoneKnowledgeOpen.tab(["directions", "concepts", "findings"].contains(kept) ? kept : "graph")
        let selection = knowledgeKept["selection"]
        guard width >= PhoneKnowledgeOpen.sideBySide || knowledgeOpen, let id = selection["id"].text else { return tab }
        let revision = selection["revision"].numeric.flatMap { Int(exactly: $0) }
        switch selection["kind"].text {
        case "direction": return .direction(id)
        case "concept", "finding": return .entry(id, revision: revision)
        // A claim is its finding; a link between two concepts is no entry of its own.
        case "connection" where id.hasPrefix("claim:"): return .entry(String(id.dropFirst("claim:".count)), revision: nil)
        default: return tab
        }
    }
}
