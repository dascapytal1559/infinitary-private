import Foundation

extension ReadOnlySession {
    /// The one change a reading-only phone still sends: a message to the first mate as one plain string, the shape
    /// the computer's `READ_ONLY_ASKS` lets through (src/shared/contractFeatures.ts).
    static func plainWords(_ channel: String, _ args: [Any]) -> Bool {
        guard channel == PhoneRequest.converse.rawValue, args.count == 1, let words = args[0] as? String else { return false }
        return !words.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    /// Update, Update later and Check for updates of the computer's own update, with no arguments: the other changes a
    /// reading-only phone sends, the shape the computer's `READ_ONLY_ASKS` lets through (src/shared/contractFeatures.ts).
    /// Restart to latest is the same way out: what it covers, and its one confirmation.
    static func homeUpdateAsk(_ channel: String, _ args: [Any]) -> Bool {
        if channel == PhoneRequest.homeRestart.rawValue {
            return args.count == 1 && (args[0] as? [String: String]).map { Set($0.keys) } == ["offer", "target", "running"]
        }
        return args.isEmpty && [PhoneRequest.homeUpdateInstall, .homeUpdateLater, .homeUpdateCheck, .homeRestartOffer].map(\.rawValue).contains(channel)
    }
}
