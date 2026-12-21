import Foundation
import Testing
@testable import InfinitaryKit

/// INF-437: a stop while a read is out, with nothing else arriving, forgot that read, and a return that replays sends
/// only the reads a cut left unanswered, so the iPad's `PhoneCatchUpTests` waited a minute for a read that never came.
/// Android's `PhoneSessionTest` holds the same.
@MainActor @Suite struct PhoneCutReadTests {
    /// The sample home's end of one connection. It replays to a phone that returns with its cursor, as a computer that
    /// kept what the phone missed does, unless `replays` is false, and leaves the last turn's read unanswered while
    /// `holdsTurn`.
    final class Computer: PhoneSocket, @unchecked Sendable {
        private let home = PhoneSampleHome(), socket: PhoneSampleSocket, replays: Bool
        private let lock = NSLock()
        private var heldTurns = 0, holding = false, asked: [String] = []
        var holdsTurn: Bool { get { lock.withLock { holding } } set { lock.withLock { holding = newValue } } }
        var turnsHeld: Int { lock.withLock { heldTurns } }
        var reads: [String] { lock.withLock { asked } }
        init(replays: Bool = true) { self.replays = replays; socket = home.connect() }

        func deliver(_ text: String) { socket.deliver(text) }

        func send(_ message: URLSessionWebSocketTask.Message) async throws {
            guard case .string(let text) = message,
                  let frame = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any] else { return }
            if replays, frame["t"] as? String == "hello", let cursor = frame["cursor"] as? [String: Any] {
                let welcome: [String: Any] = ["t": "welcome", "epoch": cursor["epoch"] ?? "", "seq": cursor["seq"] ?? 0, "catchUp": "replay",
                                              "access": "full", "protocolVersion": PhoneContract.version, "name": "Studio", "changes": [String]()]
                return socket.deliver(String(decoding: try JSONSerialization.data(withJSONObject: welcome), as: UTF8.self))
            }
            let channel = frame["channel"] as? String
            let held = lock.withLock { () -> Bool in
                if let channel { asked.append(channel) }
                guard holding, channel == PhoneRequest.lastTurn.rawValue else { return false }
                heldTurns += 1
                return true
            }
            if !held { try await socket.send(message) }
        }

        func receive() async throws -> URLSessionWebSocketTask.Message { try await socket.receive() }
        func sendPing(pongReceiveHandler: @escaping @Sendable (Error?) -> Void) { socket.sendPing(pongReceiveHandler: pongReceiveHandler) }
        func cancel(with closeCode: URLSessionWebSocketTask.CloseCode, reason: Data?) { socket.cancel(with: closeCode, reason: reason) }
        var closeCode: URLSessionWebSocketTask.CloseCode { .invalid }
    }

    private func until(_ what: String, _ done: () -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(20)
        while !done() {
            try #require(ContinuousClock.now < deadline, "Waited too long for \(what)")
            try await Task.sleep(for: .milliseconds(1))
        }
    }

    @Test func aReadOutAtAStopGoesAgainAtTheReturn() async throws {
        let first = Computer(), second = Computer()
        var dials = [first, second]
        let session = ReadOnlySession(mac: JoinedMac(addresses: [], pin: String(repeating: "a", count: 43), deviceID: "phone-1", name: "Studio"),
                                      phone: nil, sampleHome: nil, dialer: { dials.removeFirst() })
        session.start()
        defer { session.stop() }
        try await until("the first reads") { session.readsCurrent }
        first.holdsTurn = true
        session.readTurn()
        try await until("the read left out") { first.turnsHeld == 1 }

        session.stop()
        session.start()
        // A replaying welcome says In reach before it sends its reads, so only the read itself says it went again.
        try await until("the read sent again") { second.reads.contains(PhoneRequest.lastTurn.rawValue) }
        _ = try await session.ask(.thread, [.string("sample-photo")])
        #expect(second.reads.filter { $0 == PhoneRequest.lastTurn.rawValue }.count == 1)
    }
}
