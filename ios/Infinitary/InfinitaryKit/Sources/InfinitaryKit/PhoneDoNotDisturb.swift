/// One reading of one card with do not disturb on, by the Mac's own rule (`DoNotDisturb`, src/renderer/src/app/stack.ts):
/// Home's row is that card alone, and every other card waits with no sign of it. Only a Disaster card
/// (`PhoneCard.level`) comes in front of it. Kept in memory for this visit; nothing saves it.
public struct PhoneDoNotDisturb: Equatable, Sendable {
    /// The card being read.
    public let cardID: String
    /// The Disaster cards that already had their turn: on the row as it began, or brought forward since.
    private var known: Set<String>
    /// The Disaster cards standing in front of the read card, the shown one last.
    private var through: [String] = []

    public init(reading card: PhoneCard, row: [PhoneCard]) {
        cardID = card.id
        known = Set(row.filter { $0.level == .disaster }.map(\.id))
    }

    public func stands(in row: [PhoneCard]) -> Bool { row.contains { $0.id == cardID } }

    /// The row while the read card is on it: the shown card alone. Once that card has left, the whole row.
    public func shown(in row: [PhoneCard]) -> [PhoneCard] {
        guard stands(in: row) else { return row }
        let id = through.last { id in row.contains { $0.id == id } } ?? cardID
        return row.filter { $0.id == id }
    }

    /// What stands after a change to the row; nil once the read card has left it. A Disaster card waits while the shown
    /// card is typed in, and comes once that typing ends.
    public func noting(_ row: [PhoneCard], typing: Bool) -> PhoneDoNotDisturb? {
        guard stands(in: row) else { return nil }
        var next = self
        next.through.removeAll { id in !row.contains { $0.id == id } }
        let shownLeft = !through.isEmpty && next.through.last != through.last
        guard !typing || shownLeft else { return next }
        let disasters = row.filter { $0.level == .disaster && $0.id != cardID && !known.contains($0.id) }.map(\.id)
        next.known.formUnion(disasters)
        // The row's first is shown first, so it goes last.
        next.through += disasters.reversed()
        return next
    }
}
