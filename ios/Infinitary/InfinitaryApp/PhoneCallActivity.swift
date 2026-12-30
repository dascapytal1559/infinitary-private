import ActivityKit
import Foundation
import InfinitaryKit

/// Keeps the call's Live Activity beside the call (docs/ios.md, "A call on the Lock Screen"): there from the moment the
/// call comes on until it ends, however it ends. While Live Activities are off in iOS's Settings there is none, and the
/// call goes on all the same.
@MainActor final class PhoneCallActivity {
    /// The Live Activity is told again this often that its call is on.
    static let beat: Duration = .seconds(60)
    /// How long iOS draws it as current after the app last spoke, so it outlives a beat or two that came late.
    static let current: TimeInterval = 180

    /// The call it stands for. Kept once the captain swiped the Live Activity away, so none comes back for that call.
    private var since: Date?
    private var startedAt = Date.distantPast
    private var state = CallActivity.ContentState(muted: false, holding: false)
    private var id: String?
    private var beating: Task<Void, Never>?
    /// iOS takes each change on its own, so they are sent one after another.
    private var line: Task<Void, Never>?

    /// The call changed, or the app came to the front: `inFront` says whether iOS lets the app start one now.
    func follow(_ call: PhoneCall, colors: PhoneGlance.Colors?, inFront: Bool) {
        guard call.stage == .live, let liveAt = call.liveAt else { end(); return }
        state = CallActivity.ContentState(muted: call.muted, holding: call.holding)
        if since == liveAt, id != nil { update() } else if inFront { start(liveAt, colors: colors) }
    }

    /// Whether everything asked of iOS so far has been done.
    func settled() async { await line?.value }

    /// Takes away every Live Activity of a call, one a run of the app that was ended left behind too.
    func end() {
        beating?.cancel(); beating = nil
        since = nil; id = nil
        let gone = Activity<CallActivity>.activities.map(\.id)
        guard !gone.isEmpty else { return }
        send { await Self.end(gone) }
    }

    /// The app is about to go, which leaves no turn of the main actor for `end`'s own line.
    func endNow() {
        let gone = Activity<CallActivity>.activities.map(\.id)
        guard !gone.isEmpty else { return }
        let done = DispatchSemaphore(value: 0)
        Task.detached { await Self.end(gone); done.signal() }
        _ = done.wait(timeout: .now() + 1)
    }

    private func start(_ liveAt: Date, colors: PhoneGlance.Colors?) {
        end()
        guard ActivityAuthorizationInfo().areActivitiesEnabled,
              let started = try? Activity.request(attributes: CallActivity(since: liveAt, colors: colors), content: content) else { return }
        since = liveAt; id = started.id; startedAt = Date()
        beating = Task { [weak self] in
            while true {
                try? await Task.sleep(for: Self.beat)
                guard !Task.isCancelled, let self else { return }
                if Date().timeIntervalSince(self.startedAt) < CallActivity.longest { self.update() } else { self.end(); return }
            }
        }
    }

    private var content: ActivityContent<CallActivity.ContentState> {
        ActivityContent(state: state, staleDate: Date().addingTimeInterval(Self.current))
    }

    private func update() {
        guard let id else { return }
        let content = content
        send { await Self.update(id, content) }
    }

    private func send(_ change: @escaping @Sendable () async -> Void) {
        let before = line
        line = Task { await before?.value; await change() }
    }

    nonisolated private static func update(_ id: String, _ content: ActivityContent<CallActivity.ContentState>) async {
        for one in Activity<CallActivity>.activities where one.id == id { await one.update(content) }
    }

    nonisolated private static func end(_ gone: [String]) async {
        for one in Activity<CallActivity>.activities where gone.contains(one.id) { await one.end(nil, dismissalPolicy: .immediate) }
    }
}

extension PhoneModel {
    /// What Mute and End on the Live Activity do. iOS may start the app for a press, when no call is on: the press then
    /// only takes away what an ended run of the app left. Each waits for the drawing, since iOS may suspend the app as
    /// soon as the press returns.
    func takeCallPresses() {
        CallActivityPresses.end = { [weak self] in
            guard let self else { return }
            connection?.call.hangUp()
            callActivity.end()
            await callActivity.settled()
        }
        CallActivityPresses.mute = { [weak self] muted in
            guard let self else { return }
            if let call = connection?.call, call.on { if call.muted != muted { call.toggleMute() } } else { callActivity.end() }
            await callActivity.settled()
        }
    }
}
