import InfinitaryKit
import SwiftUI
import XCTest
@testable import Infinitary
@testable import InfinitaryKit

/// INF-1550's approved plan: with the phone locked or another app in front no card is in front, so a call's voice "moves
/// and presses no card" (docs/live-voice/while-locked.md, "No card in front"). A section the voice asked for in sight can
/// still be waiting as the app leaves. The review found that a call that then ended out of sight let the wait go on and
/// scroll the hidden card. Runs Home's own move over a drawn card, with a computer and a call that answer here.
@MainActor final class PhoneSectionAwayTests: XCTestCase {
    private enum Leaves: CaseIterable { case locks, locksAndEnds, ends, stays }

    /// Every way the call goes on or not, at each of the two waits: for room to show the card in, with a keyboard over all
    /// of it, and for the card's page.
    func testASectionStopsWaitingOnceItsCallIsOutOfSightOrOver() async throws {
        let computer = Computer(card: Self.plan)
        let session = ReadOnlySession(mac: JoinedMac(addresses: [], pin: "section", deviceID: "section", name: "Studio"),
                                      phone: nil, sampleHome: nil, dialer: { computer })
        session.start()
        defer { session.stop() }
        try await until("the card") { session.cards.count == 1 }
        let line = Line(), sound = Sound()
        session.call.link = line
        session.call.audio = sound

        let window = UIWindow(windowScene: try await scene())
        window.rootViewController = UIHostingController(rootView: PhoneCards(session: session, sharedFoot: true) { stage, pager in
            VStack(spacing: 0) { stage; pager }
        }.environment(PhoneMessageContext()))
        window.makeKeyAndVisible()
        defer { window.isHidden = true; window.rootViewController = nil }
        let move = PhoneVoiceMove(id: "m1", move: "cards.show-section",
                                  section: PhoneVoiceSection(cardID: "card-plan", version: nil, kind: "heading", name: "Storage format"))
        try await until("Home's mover") { session.call.mover != nil }
        let mover = try XCTUnwrap(session.call.mover)
        // The first section comes up once the card has drawn; from there each case starts at the card's top.
        await session.call.start(card: "card-plan")
        try await until("the drawn card") { self.scroller(in: window).map { $0.contentSize.height > $0.bounds.height * 2 } ?? false }
        let scroller = try XCTUnwrap(scroller(in: window))
        let top = scroller.contentOffset
        var drawn = PhoneVoiceMoved.refused("")
        try await until("a section in the drawn card") { drawn = await mover(move); return drawn == .ran(card: "card-plan") }

        for covered in [true, false] {
            for leaves in Leaves.allCases {
                let what = "\(leaves), \(covered ? "waiting for room" : "waiting for the page")"
                scroller.setContentOffset(top, animated: false)
                if !session.call.on { await session.call.start(card: "card-plan") }
                XCTAssertEqual(session.call.stage, .live, what)
                if covered { keyboard(over: window, up: true) }
                var began = false, moved: PhoneVoiceMoved?
                let run = Task { began = true; moved = await mover(move) }
                while !began { await Task.yield() }
                XCTAssertNil(moved, "The section waited for nothing, so this shows nothing: \(what)")
                switch leaves {
                case .locks: session.call.left()
                case .locksAndEnds: session.call.left(); session.call.hangUp()
                case .ends: session.call.hangUp()
                case .stays: break
                }
                if covered { keyboard(over: window, up: false) }
                await run.value
                // An animated scroll starts at once and lands later.
                if leaves == .stays {
                    XCTAssertEqual(moved, .ran(card: "card-plan"), what)
                    try await until("the section scrolled to, \(what)") { scroller.contentOffset.y > top.y + 100 }
                } else {
                    XCTAssertEqual(moved, .refused(PhoneVoiceMoveRefusal.noCard), what)
                    try await Task.sleep(for: .milliseconds(100))
                    XCTAssertEqual(scroller.contentOffset.y, top.y, accuracy: 0.5, what)
                }
                session.call.back()
            }
        }
        session.call.hangUp()
    }

    private static let plan: [String: Any] = {
        let filler = String(repeating: "<p>Each chapter keeps its own markers beside it.</p>", count: 40)
        return ["id": "card-plan", "title": "Where markers are stored", "author": "crewmate", "actions": [Any](),
                "body": filler + "<h2>Storage format</h2><p>One row per marker.</p>" + filler]
    }()

    /// UIKit's own notice of a keyboard that stands over the whole window, or leaves it.
    private func keyboard(over window: UIWindow, up: Bool) {
        let screen = window.screen.bounds
        NotificationCenter.default.post(name: UIResponder.keyboardDidChangeFrameNotification, object: nil, userInfo: [
            UIResponder.keyboardFrameEndUserInfoKey: NSValue(cgRect: up ? screen : screen.offsetBy(dx: 0, dy: screen.height)),
        ])
    }

    private func scroller(in window: UIWindow) -> UIScrollView? {
        func body(_ view: UIView) -> CardBodyView? {
            (view as? CardBodyView) ?? view.subviews.lazy.compactMap(body).first
        }
        var at = body(window)?.superview
        while let view = at {
            if let scroller = view as? UIScrollView { return scroller }
            at = view.superview
        }
        return nil
    }

    private func scene() async throws -> UIWindowScene {
        var connected: UIWindowScene?
        try await until("the app's scene") {
            connected = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
            return connected != nil
        }
        return try XCTUnwrap(connected)
    }

    private func until(_ what: String, _ done: () async -> Bool) async throws {
        var deadline = PhoneWaitDeadline(30)
        while await !done() {
            if deadline.expired() { throw PhoneError.refused("Never saw: \(what)") }
            try await Task.sleep(for: .seconds(PhoneWaitDeadline.tick))
        }
    }

    /// A computer with one card; the sample home answers every other read.
    private final class Computer: PhoneSocket, @unchecked Sendable {
        private let home = PhoneSampleHome(), socket: PhoneSampleSocket, card: [String: Any]
        init(card: [String: Any]) { socket = home.connect(); self.card = card }
        func send(_ message: URLSessionWebSocketTask.Message) async throws {
            guard case .string(let text) = message,
                  let frame = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any],
                  frame["channel"] as? String == PhoneContract.cards else { return try await socket.send(message) }
            let answer: [String: Any] = ["t": "result", "id": frame["id"] ?? 0, "ok": true, "value": [card]]
            socket.deliver(String(decoding: try JSONSerialization.data(withJSONObject: answer), as: UTF8.self))
        }
        func receive() async throws -> URLSessionWebSocketTask.Message { try await socket.receive() }
        func sendPing(pongReceiveHandler: @escaping @Sendable (Error?) -> Void) { socket.sendPing(pongReceiveHandler: pongReceiveHandler) }
        func cancel(with closeCode: URLSessionWebSocketTask.CloseCode, reason: Data?) { socket.cancel(with: closeCode, reason: reason) }
        var closeCode: URLSessionWebSocketTask.CloseCode { .invalid }
    }

    /// The computer's side of a call: every start is taken at once.
    private final class Line: PhoneCallLink {
        private var calls = 0
        func liveVoiceState() async throws -> String { "ready" }
        func startCall(card: String?) async throws -> PhoneCallStarted {
            calls += 1
            return PhoneCallStarted(started: true, callId: "call-\(calls)")
        }
        func sendSpeech(_ callID: String, _ pcm: Data) async throws -> Double? { nil }
        func showOnCall(_ callID: String, card: String?) async throws {}
        func tellOutput(_ callID: String, _ output: PhoneCallOutput) async throws {}
        func answerMove(_ callID: String, _ moveID: String, _ moved: PhoneVoiceMoved) async throws {}
        func endCall(_ callID: String) async throws {}
    }

    private final class Sound: PhoneCallAudio {
        func allowed() async -> Bool { true }
        func start(hear: @escaping @MainActor ([Float]) -> Void, lost: @escaping @MainActor () -> Void,
                   played: @escaping @MainActor (PhoneCallOutput) -> Void) async throws {}
        func play(_ pcm: Data, reply: String?) {}
        func played(_ reply: String) -> PhoneCallPlayed? { nil }
        func cut() {}
        func stop() {}
        var speaking: Bool { false }
        var level: Double { 0 }
    }
}
