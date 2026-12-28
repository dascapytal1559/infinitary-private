import Foundation

/// One page of the thread beside a task's record, newest first (`inf:tasks:thread`, `src/shared/taskThread.ts`).
public struct PhoneTaskThreadPage: Decodable, Sendable {
    public struct Line: Decodable, Sendable, Equatable {
        /// Unique and ordered with the message's time; the page cursor names it.
        public let key: String
        public let message: PhoneJSON
        /// The card the words were said under, or whose button was pressed.
        public let card: PhoneConversationRound.Card?
        /// A press of a card's own button: the message's text is the button's words.
        public let choice: Bool?
        var at: Double { message["at"].numeric ?? 0 }
    }

    public let lines: [Line]
    public let more: Bool
    public let total: Int
}

/// The thread as the record holds it, oldest first: every line it has read, as the Mac keeps them
/// (`RecordThread.tsx`), since a newer page pushes lines out of its own window and not out of the thread.
public struct PhoneTaskThread: Sendable, Equatable {
    public private(set) var lines: [PhoneTaskThreadPage.Line] = []
    private var counted = 0
    /// The held lines as the thread's messages: an answer and the revision written with it are one (`PhoneThreadEntries`).
    private var rows: [PhoneTaskThreadPage.Line] = []
    /// The first row's number. An older page takes it down by the rows it adds and a newer one leaves it, so a row keeps
    /// its number both as older ones join above and as an answer joins the revision already shown.
    public private(set) var base = 0

    public init() {}

    /// Every line of the thread, read or not.
    public var total: Int { max(counted, lines.count) }
    /// The lines older than the oldest one held.
    public var unread: Int { total - lines.count }

    /// What the next older read names; nil with nothing older.
    public var cursor: [String: Any]? {
        guard unread > 0, let first = lines.first else { return nil }
        return ["at": first.at, "id": first.key]
    }

    public mutating func take(newest page: PhoneTaskThreadPage) {
        // A newest page that meets none of the held lines, with more before it, left a gap no older read would fill:
        // the thread starts again from that page.
        let held = Set(lines.map(\.key))
        if page.more && !held.isEmpty && !page.lines.contains(where: { held.contains($0.key) }) { lines = [] }
        let starts = lines.isEmpty
        counted = page.total
        keep(page.lines)
        if starts { base = unread }
    }

    public mutating func take(older page: PhoneTaskThreadPage) {
        let shown = rows.count
        keep(page.lines)
        base -= rows.count - shown
    }

    private mutating func keep(_ more: [PhoneTaskThreadPage.Line]) {
        var byKey = Dictionary(lines.map { ($0.key, $0) }, uniquingKeysWith: { _, last in last })
        for line in more { byKey[line.key] = line }
        lines = byKey.values.sorted { $0.at == $1.at ? $0.key < $1.key : $0.at < $1.at }
        rows = PhoneThreadEntries.placed(lines.map(\.message)).map { entry in
            let own = lines[entry.at]
            return PhoneTaskThreadPage.Line(key: own.key, message: entry.message, card: own.card, choice: own.choice)
        }
    }

    /// The card whose tile stands before this row: the first one said under it after words under another, or none.
    public func cardOpening(at index: Int) -> PhoneConversationRound.Card? {
        guard rows.indices.contains(index), let card = rows[index].card else { return nil }
        return index > 0 && rows[index - 1].card?.id == card.id ? nil : card
    }

    /// The rows the thread draws, in the card thread's own message shape: each held row, then the captain's lines
    /// this phone has sent and the computer has not yet shown.
    public func messages(sending: [PhoneIntent], task: String) -> [PhoneJSON] {
        let held = rows.map { line -> PhoneJSON in
            guard line.choice == true, case .object(var message) = line.message else { return line.message }
            message["text"] = .string(PhoneMessages.shellConversationChose(label: line.message["text"].text ?? ""))
            return .object(message)
        }
        return held + sending.compactMap { intent in
            guard case let .steer(id, text, _) = intent.kind, id == task else { return nil }
            return .object(["id": .number(Double(-intent.id)), "who": .string("captain"), "text": .string(text),
                            "at": .number(intent.at.timeIntervalSince1970 * 1000), "sending": .bool(true)])
        }
    }
}
