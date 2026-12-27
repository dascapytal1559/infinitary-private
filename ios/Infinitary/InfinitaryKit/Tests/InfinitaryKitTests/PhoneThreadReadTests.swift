import Foundation
import Testing
@testable import InfinitaryKit

/// The approved plan for a card's thread icon: its dot clears on every device once a thread is read on one, so a read
/// made out of reach is sent once the computer is back (docs/card-threads.md, "Read on every device").
@MainActor @Suite struct PhoneThreadReadTests {
    /// The computer's kept thread, shared by the connections to it.
    final class Home: @unchecked Sendable {
        private let lock = NSLock()
        private var mark = 4, heard: [Double] = [], away = false
        /// Out of reach, every connection to it fails.
        var outOfReach: Bool { get { lock.withLock { away } } set { lock.withLock { away = newValue } } }
        private var read: Int { lock.withLock { mark } }
        var requests: [Double] { lock.withLock { heard } }
        func take(_ message: Double) { lock.withLock { heard.append(message); mark = max(mark, Int(message)) } }
        var thread: [String: Any] {
            ["cardId": "sample-photo", "readThrough": read, "messages": [
                ["id": 4, "cardId": "sample-photo", "who": "captain", "text": "Which photo is newest?", "at": 1_793_000_000_000],
                ["id": 5, "cardId": "sample-photo", "who": "firstmate", "text": "The sunflowers.", "at": 1_793_000_060_000]]]
        }
    }

    /// One connection to that computer; the sample answers every other read.
    final class Computer: PhoneSocket, @unchecked Sendable {
        private let sample = PhoneSampleHome(), socket: PhoneSampleSocket, home: Home
        init(_ home: Home) { self.home = home; socket = sample.connect() }

        func send(_ message: URLSessionWebSocketTask.Message) async throws {
            guard !home.outOfReach else { throw URLError(.networkConnectionLost) }
            guard case .string(let text) = message,
                  let frame = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any] else { return }
            let result = { (value: Any) in ["t": "result", "id": frame["id"] ?? 0, "ok": true, "value": value] as [String: Any] }
            let args = frame["args"] as? [Any] ?? []
            if frame["channel"] as? String == PhoneCardRequest.thread.rawValue, args.first as? String == "sample-photo" {
                try say(result(home.thread))
            } else if frame["channel"] as? String == PhoneCardRequest.threadRead.rawValue, let id = args.last as? Double {
                home.take(id)
                try say(result(["ok": true]))
            } else { try await socket.send(message) }
        }
        private func say(_ frame: [String: Any]) throws {
            socket.deliver(String(decoding: try JSONSerialization.data(withJSONObject: frame), as: UTF8.self))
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

    @Test func aThreadReadOutOfReachReadsAtOnceAndReachesTheComputerLater() async throws {
        let home = Home()
        var computers: [Computer] = []
        let session = ReadOnlySession(mac: JoinedMac(addresses: [], pin: String(repeating: "a", count: 43), deviceID: "phone-1", name: "Studio"),
                                      phone: nil, sampleHome: nil, dialer: {
            let computer = Computer(home)
            computers.append(computer)
            return computer
        })
        session.start()
        defer { session.stop() }
        try await until("the computer") { session.contact == "in-reach" }
        try await session.readThread("sample-photo")
        #expect(session.threadReadThrough("sample-photo") == 4)

        home.outOfReach = true
        computers.last?.cancel(with: .goingAway, reason: nil)
        try await until("the computer out of reach") { session.contact == "lost" }
        session.markThreadRead("sample-photo", through: 5)
        #expect(session.threadReadThrough("sample-photo") == 5, "The line reads as read with the computer out of reach")
        #expect(home.requests.isEmpty)
        home.outOfReach = false
        try await until("the computer to hear of it") { home.requests == [5] }

        // An older read, and one already made, send nothing more.
        session.markThreadRead("sample-photo", through: 4)
        session.markThreadRead("sample-photo", through: 5)
        #expect(session.threadReadThrough("sample-photo") == 5)
        // A read of the thread sent after them has its answer, so one of theirs would have reached the computer first.
        try await session.readThread("sample-photo")
        #expect(home.requests == [5])
    }

    /// A computer from before the mark sends none, and is asked nothing it cannot read.
    @Test func aComputerWithoutTheMarkIsNeverAsked() {
        let older = PhoneJSON.object(["cardId": .string("c-1"), "messages": .array([])])
        #expect(PhoneIntentFold.threads(["c-1": older], [], read: ["c-1": 5])["c-1"] == older)
    }
}
