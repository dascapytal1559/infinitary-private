/// How much of the strip above the message box each round takes (docs/ios.md, "Talk and tasks"). The captain's ask:
/// "Lets update the design to try to show more of the lastest turn from both human and firstmate".
public enum PhoneStrip {
    /// The newest round's lines in all, and the most the captain's words take of them.
    public static let newestLines = 5
    public static let wordsLines = 2

    /// The newest round runs longer only while nothing shares Home's height with it: with a card up, or the box at the
    /// top for Apple Pencil, each line stays one, so the card keeps its height and the box stays put.
    public static func runsLonger(cardUp: Bool, pencilRoom: Bool) -> Bool { !cardUp && !pencilRoom }

    /// The reply's lines: what the words, on the lines they took, leave of the newest round's.
    public static func replyLines(afterWords taken: Int) -> Int { newestLines - min(max(taken, 1), wordsLines) }

    public struct Room: Equatable, Sendable {
        public let height: Double
        public let showsOlder: Bool
    }

    /// The height the strip takes and whether the older round draws in it. While `longer` holds (nothing shares Home's
    /// height with the strip), a newest round with a reply line keeps the height of two one-line rounds,
    /// `twoOneLineRounds`, whether or not there is an older round, so Home does not move as replies land, and an older
    /// round draws only when it fits in what the newest leaves. A card round with no reply line is one row, so both
    /// draw. With a card up or the box at the top for Apple Pencil (`longer == false`), only the newest round draws at
    /// its own height.
    public static func room(
        newest: Double,
        older: Double?,
        newestHasReply: Bool,
        longer: Bool,
        twoOneLineRounds: Double,
        gap: Double
    ) -> Room {
        guard longer else { return Room(height: newest, showsOlder: false) }
        guard let older else {
            return Room(height: newestHasReply ? max(twoOneLineRounds, newest) : newest, showsOlder: false)
        }
        let both = older + gap + newest
        let kept = newestHasReply ? twoOneLineRounds : both
        // Half a point: measured heights round to the screen's pixels.
        return Room(height: max(kept, newest), showsOlder: both <= kept + 0.5)
    }
}
