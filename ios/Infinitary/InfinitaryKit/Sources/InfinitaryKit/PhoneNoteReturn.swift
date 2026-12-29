import Foundation

/// Bringing back a note closed with Got it, on the phone (docs/composer.md, "Bringing back a note"; docs/ios.md, "Talk
/// and tasks"): which presses offer their revert icon, and until when. Each press keeps its own minute. The closed
/// note's own Bring back has no limit, so the computer never refuses a note for its age.
public enum PhoneNoteReturn {
    /// The note this press closed, while the press is inside its minute (`NOTE_UNDO_WINDOW_MS`).
    public static func revertible(_ round: PhoneConversationRound?, now: Date = Date()) -> String? {
        guard let round, remaining(round, now: now) != nil else { return nil }
        return round.card?.id
    }

    /// How long until the press leaves its minute; nil once it has or never could.
    static func remaining(_ round: PhoneConversationRound, now: Date) -> Duration? {
        guard round.kind == .choice, round.bringBack, !round.takenBack else { return nil }
        let left = round.at + PhoneContract.noteUndoWindowMs - now.timeIntervalSince1970 * 1000
        return left >= 0 ? .milliseconds(Int64(left.rounded(.up)) + 1) : nil
    }

    /// How long until the next of these presses leaves its minute, when the icons are drawn again; nil when none is
    /// inside one.
    public static func nextEnd(_ rounds: [PhoneConversationRound], now: Date = Date()) -> Duration? {
        rounds.compactMap { remaining($0, now: now) }.min()
    }
}

extension ReadOnlySession {
    /// Brings back a note closed with Got it and answers the card now up, which the computer turns Home to on every
    /// screen (`open_card_shown`); throws why the note stays closed.
    public func bringBackNote(_ id: String) async throws -> String {
        let result = try await ask(.bringBackNote, [.string(id)])
        guard let card = result["card"].text else {
            throw PhoneRequestError(result["refusal"].text ?? PhoneMessages.cardBringBackFailed())
        }
        return card
    }
}
