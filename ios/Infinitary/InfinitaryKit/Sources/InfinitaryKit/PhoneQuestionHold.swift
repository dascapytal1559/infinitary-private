/// Whether an open question on a card, such as the one before Discard, is brought back into view. A new card's count can
/// move the pager from beside the message box to a row of its own, whose height comes off the card, and a question after
/// the body then ended with its buttons below the card's edge.
///
/// Only lost room brings it back. A fold opened or a body still growing must not move what the captain reads, and a
/// scroll that takes the buttons away lets them go until the end of the card shows again.
/// Android holds the same rule in KeepsInView.kt.
public struct PhoneQuestionHold: Sendable {
    /// The card's scroller at one moment, in points: how far it is scrolled, the height it shows and its content's.
    public struct Reading: Equatable, Sendable {
        public let offset, room, content: Double
        public init(offset: Double, room: Double, content: Double) {
            self.offset = offset; self.room = room; self.content = content
        }
        func showsEnd(within slack: Double) -> Bool { content - room - offset <= slack + 0.5 }
        /// How far the card is scrolled past its content's end, which leaves as much blank under the buttons.
        var past: Double { offset - max(0, content - room) }
    }

    private var last: Reading?
    private var held = false
    /// Room was lost under a held question and its buttons do not show yet.
    private var owed = false
    /// Where the card stood as it last lost room, until a scroll to its end was undone once.
    private var left: Double?
    /// Whether the last answer asks again for an undone scroll. Asked for in the update that undid it, it is lost too.
    public private(set) var undone = false
    public init() {}

    /// Takes each reading in turn; true when the question should be brought to the card's end: the card lost room under
    /// buttons that showed, or was left scrolled past its content. `slack` is the blank under the buttons. It stays true
    /// until a reading shows the buttons, since an animated move takes the room in many steps and a scroll asked for in
    /// the middle of one can be lost. `moves` says a finger or typing sets the scroll now, and `settles` that a scroll to
    /// the end would still land past it, so the answer waits for the first reading after.
    public mutating func follows(_ now: Reading, slack: Double, moves: Bool, settles: Bool = false) -> Bool {
        defer { last = now }
        undone = false
        if now.showsEnd(within: slack) {
            held = true; owed = false
            return !moves && !settles && now.past > slack + 0.5
        }
        guard held, !moves, let last, abs(now.content - last.content) < 0.5,
              now.offset >= last.offset - 0.5 || undoes(now, last) else {
            held = false; owed = false; left = nil
            return false
        }
        if now.room < last.room { owed = true; left = now.offset }
        // Asked for again once, so a layout that kept undoing it could not keep the card moving.
        else if now.offset < last.offset - 0.5 { owed = true; left = nil; undone = true }
        return owed && !settles
    }

    /// On a busy phone SwiftUI's scroller can apply an offset it had queued before the scroll to the end, which puts the card
    /// back where it stood milliseconds after it landed. That is no scroll of the reader's, who would not land on that very
    /// place with the card's room unchanged.
    private func undoes(_ now: Reading, _ last: Reading) -> Bool {
        guard let left else { return false }
        return abs(now.offset - left) < 0.5 && abs(now.room - last.room) < 0.5
    }
}
