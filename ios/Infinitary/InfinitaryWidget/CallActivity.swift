import ActivityKit
import AppIntents
import InfinitaryKit

/// What a call's Live Activity holds (docs/ios.md, "A call on the Lock Screen"): which call it is, when it came on,
/// whether it is muted or held, and the app's colors. Nothing said on the call, no card and no computer's name is in it,
/// since anyone who looks at a locked phone reads it.
struct CallActivity: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var muted: Bool
        var holding: Bool
    }

    /// `PhoneCall.id`, never shown: a press names the call it was drawn for by it.
    let call: String
    let since: Date
    let colors: PhoneGlance.Colors?

    /// iOS ends a Live Activity after eight hours; the app takes the call's away a minute before, so none stays on the
    /// Lock Screen counting a call it no longer follows.
    static let longest: TimeInterval = 8 * 3600 - 60
}

/// What a press on the Live Activity does. iOS runs its two actions in the app's process, but their types are compiled
/// into the widget part too, which has no call, so the app hands over what each does.
@MainActor enum CallActivityPresses {
    static var end: (String) async -> Void = { _ in }
    static var mute: (String, Bool) async -> Void = { _, _ in }
}

/// End on the Live Activity. Shortcuts and Siri never offer it.
struct EndCallIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "phoneCallEnd"
    static let isDiscoverable = false

    @Parameter(title: "phoneCallControls") var call: String

    init() {}
    init(call: String) { self.call = call }

    @MainActor func perform() async throws -> some IntentResult {
        await CallActivityPresses.end(call)
        return .result()
    }
}

/// Mute on the Live Activity. It names the state it asks for, so a press on a drawing that is behind never opens the
/// microphone by toggling twice.
struct MuteCallIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "phoneCallMute"
    static let isDiscoverable = false

    @Parameter(title: "phoneCallControls") var call: String
    @Parameter(title: "phoneCallMuted") var muted: Bool

    init() {}
    init(call: String, muted: Bool) { self.call = call; self.muted = muted }

    @MainActor func perform() async throws -> some IntentResult {
        await CallActivityPresses.mute(call, muted)
        return .result()
    }
}
