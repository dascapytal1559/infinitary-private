/// How much of the strip above the message box each round takes (docs/ios.md, "Talk and tasks"). The captain's ask,
/// INF-271's plan: the newest exchange shows the captain's message and the first mate's reply whole, with a card up or
/// not, and a button folds them to one line each. This replaces INF-220's five-line limit.
public enum PhoneStrip {
    /// The width the button takes from the reply's last line; its touch area is 44 points square around it.
    public static let buttonRoom = 32.0
    public static let buttonTouch = 44.0

    /// Whether the button shows: a message runs past one line, or the exchange is minimized, which must stay reversible.
    public static func showsButton(runsPastOneLine: Bool, minimized: Bool) -> Bool { runsPastOneLine || minimized }

    /// The tallest the newest exchange stands before it scrolls in place: a quarter of the screen's height rounded
    /// down to whole lines, and never under the two one-line rounds that fit the strip with no card up, so large text
    /// is not clipped by it.
    public static func tallest(screen: Double, line: Double, twoOneLineRounds: Double) -> Double {
        guard line > 0 else { return max(screen / 4, twoOneLineRounds) }
        return max((screen / 4 / line).rounded(.down) * line, twoOneLineRounds)
    }

    public struct Room: Equatable, Sendable {
        public let height: Double
        public let showsOlder: Bool
    }

    /// The height the strip takes and whether the older round draws in it. With nothing sharing Home's height with it
    /// (`alone == false`: no card up, the box not at the top for Apple Pencil, not minimized), a newest round with a
    /// reply line keeps the height of two one-line rounds, `twoOneLineRounds`, whether or not there is an older round, so
    /// Home does not move as replies land, and an older round draws only when it fits in what the newest leaves. A
    /// card round with no reply line is one row, so both draw. A newest round taller than that grows the strip up to
    /// `tallest`, past which its height holds and the round scrolls. With a card up, the box at the top or the
    /// exchange minimized (`alone == true`), only the newest round draws, at its own height up to `tallest`.
    public static func room(
        newest: Double,
        older: Double?,
        newestHasReply: Bool,
        alone: Bool,
        twoOneLineRounds: Double,
        gap: Double,
        tallest: Double
    ) -> Room {
        guard !alone else { return Room(height: min(newest, tallest), showsOlder: false) }
        guard let older else {
            return Room(height: min(newestHasReply ? max(twoOneLineRounds, newest) : newest, tallest), showsOlder: false)
        }
        let both = older + gap + newest
        let kept = newestHasReply ? twoOneLineRounds : both
        // Half a point: measured heights round to the screen's pixels.
        return Room(height: min(max(kept, newest), tallest), showsOlder: both <= kept + 0.5)
    }
}
