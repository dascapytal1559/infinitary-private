import Foundation

/// What waits in an unread card: one the captain never saw, or a change to one they did. The desktop's `unreadKind`
/// (`src/shared/cards.ts`) is the same rule.
public enum PhoneUnreadKind: Sendable, CaseIterable { case new, updated }

extension PhoneCard {
    /// Which of the two this card is while it is unread. A computer that sends no `seen` tells nothing, so it reads new.
    public var unreadKind: PhoneUnreadKind { value["seen"].flag ? .updated : .new }
}

/// The pager's count of unread cards, split by kind.
public struct PhoneUnreadCount: Equatable, Sendable {
    public struct Part: Equatable, Sendable {
        public let kind: PhoneUnreadKind
        public let count: Int
        public init(kind: PhoneUnreadKind, count: Int) { self.kind = kind; self.count = count }
    }
    /// In the order they are drawn and said, new first, with no zero among them.
    public let parts: [Part]

    public init(_ unread: [PhoneCard]) {
        parts = PhoneUnreadKind.allCases.compactMap { kind in
            let count = unread.count { $0.unreadKind == kind }
            return count > 0 ? Part(kind: kind, count: count) : nil
        }
    }

    /// What VoiceOver says: "1 new, 1 updated".
    public var words: String {
        let said = parts.map { $0.kind == .new ? PhoneMessages.uiCardStackNew(count: $0.count) : PhoneMessages.uiCardStackUpdated(count: $0.count) }
        guard said.count == 2 else { return said.first ?? "" }
        return PhoneMessages.uiCardStackNewAndUpdated(fresh: said[0], updated: said[1])
    }
}
