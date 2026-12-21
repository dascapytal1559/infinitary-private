import Foundation

/// One thing a card waits for once its author's answer named it: a task by its key, or another card
/// (docs/card-threads.md, "A card that waits for work").
public struct PhoneCardWaitName: Decodable, Equatable, Sendable {
    public let kind: String
    public let label: String
    public init(kind: String, label: String) { self.kind = kind; self.label = label }

    /// The Mac's `cardWaitWords` (src/shared/cardWait.ts): a Tasks row, its record and the card's thread all read this.
    public static func words(_ on: [PhoneCardWaitName]) -> String {
        func named(_ kind: String) -> String { PhoneFormats.list(on.filter { $0.kind == kind }.map(\.label)) }
        let tasks = named("task"), cards = named("card")
        if cards.isEmpty { return PhoneMessages.cardWaitsForWork(on: tasks) }
        return tasks.isEmpty ? PhoneMessages.cardWaitsForAnswer(cards: cards)
            : PhoneMessages.cardWaitsForWorkAndAnswer(cards: cards, on: tasks)
    }
}

/// A task's card that waits for work, off the captain's stack (the Mac's `cardWaitViewSchema`, src/shared/tasks.ts).
public struct PhoneCardWait: Decodable, Sendable {
    public let cardId: String
    public let on: [PhoneCardWaitName]
    public let since: Double
    public var words: String { PhoneCardWaitName.words(on) }
}

extension PhoneCard {
    /// On the captain's stack, as the Mac's `onStage`: a new card waits for its author's close-out, but one sent back
    /// with a reply stays.
    public var onStage: Bool { awaiting == nil || sentBackAt != nil }
    /// Off the stack until work its author named ends; its buttons stay live, so the captain can decide early.
    public var waitsForWork: Bool { awaiting == "work" && value["waitsFor"] != .null }
    /// The work it waits for still goes on, so its author is not at work on it.
    var holdsForWork: Bool { waitsForWork && value["waitsFor"]["over"] == .null }
    /// The thread's line while it waits (the Mac's `threadWaitWords`); nil on every other card.
    public var waitLine: String? {
        guard waitsForWork, !isPast else { return nil }
        guard holdsForWork else { return PhoneMessages.cardThreadWaitWorkOver() }
        let on = value["waitsFor"]["on"].list.compactMap { entry in
            entry["kind"].text.flatMap { kind in entry["label"].text.map { PhoneCardWaitName(kind: kind, label: $0) } }
        }
        return PhoneMessages.cardThreadWaitWork(waits: PhoneCardWaitName.words(on))
    }
}

/// The cards that wait for work and that Home still shows on this device (docs/card-threads.md, "A card that waits for
/// work"); nothing else counts them.
public struct PhoneWaitingOnHome: Equatable, Sendable {
    /// The one the captain opened, or was reading as its wait began, until they move on from it.
    public private(set) var opened: String?
    /// The cards whose choice Swipe to decide's deck is throwing, holding for Undo or sending. Each stays whichever card
    /// is `opened`: off the stack, the deck would drop its choice unsent.
    public var deciding: Set<String> = []

    public init() {}

    public func shows(_ card: PhoneCard) -> Bool { card.waitsForWork && (card.id == opened || deciding.contains(card.id)) }

    mutating func open(_ card: String, among cards: [PhoneCard]) {
        if cards.contains(where: { $0.id == card && $0.waitsForWork }) { opened = card }
    }

    mutating func leave(_ card: String) { if opened == card { opened = nil } }

    /// The cards went from `before` to `now` while the captain was `reading` one.
    mutating func settle(reading: String?, before: [PhoneCard], now: [PhoneCard]) {
        if let shown = opened { opened = nil; open(shown, among: now); return }
        guard let reading, before.contains(where: { $0.id == reading && $0.onStage }) else { return }
        open(reading, among: now)
    }
}

extension ReadOnlySession {
    func keepOpened(before: [PhoneCard]) {
        var kept = waitingOnHome
        kept.settle(reading: readingCard, before: before, now: cards)
        if kept != waitingOnHome { waitingOnHome = kept }
    }

    /// Opens a card that waits for work: the captain pointed at it, or its choice came back unsent. Any other card is
    /// left as it is.
    public func openWaiting(_ card: String) { waitingOnHome.open(card, among: cards) }

    /// The captain moved on from the card that waits for work, or put it away: it goes back to its Tasks row.
    public func leaveWaiting(_ card: String) { waitingOnHome.leave(card) }

    /// Swipe to decide's deck says which cards' choices it holds or is sending.
    public func deckDecides(_ cards: Set<String>) { waitingOnHome.deciding = cards }
}
