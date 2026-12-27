import Foundation
import Testing
@testable import InfinitaryKit

/// The ask: a panel on the iPhone can mark the cards the captain has not seen, and the ones they put aside, as the card
/// stack does, by card id alone.
@MainActor @Suite struct PhonePanelCardIdsTests {
    /// A computer whose card list is the test's; the sample home answers every other read.
    final class Computer: PhoneSocket, @unchecked Sendable {
        private let home = PhoneSampleHome(), socket: PhoneSampleSocket
        private let cards: [[String: Any]]
        init(cards: [[String: Any]]) { socket = home.connect(); self.cards = cards }

        func send(_ message: URLSessionWebSocketTask.Message) async throws {
            guard case .string(let text) = message,
                  let frame = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any] else { return }
            if frame["t"] as? String == "hello" {
                say(["t": "welcome", "epoch": "panel-cards", "seq": 0, "catchUp": "reload", "access": "full",
                     "protocolVersion": PhoneContract.version])
            } else if frame["channel"] as? String == PhoneContract.cards {
                say(["t": "result", "id": frame["id"] ?? 0, "ok": true, "value": cards])
            } else { try await socket.send(message) }
        }
        func say(_ frame: [String: Any]) {
            socket.deliver(String(decoding: (try? JSONSerialization.data(withJSONObject: frame)) ?? Data(), as: UTF8.self))
        }
        func receive() async throws -> URLSessionWebSocketTask.Message { try await socket.receive() }
        func sendPing(pongReceiveHandler: @escaping @Sendable (Error?) -> Void) { socket.sendPing(pongReceiveHandler: pongReceiveHandler) }
        func cancel(with closeCode: URLSessionWebSocketTask.CloseCode, reason: Data?) { socket.cancel(with: closeCode, reason: reason) }
        var closeCode: URLSessionWebSocketTask.CloseCode { .invalid }
    }

    private func card(_ id: String, _ more: [String: Any] = [:]) -> [String: Any] {
        ["id": id, "title": "Chart the northern entrance", "author": "firstmate", "body": "<p>Charted.</p>",
         "actions": [Any]()].merging(more) { _, new in new }
    }

    private func read(_ sent: [[String: Any]]) async throws -> PhonePanelCardIds {
        let computer = Computer(cards: sent)
        let session = ReadOnlySession(mac: JoinedMac(addresses: [], pin: String(repeating: "a", count: 43), deviceID: "phone-1", name: "Studio"),
                                      phone: nil, sampleHome: nil, dialer: { computer })
        session.start()
        defer { session.stop() }
        let deadline = ContinuousClock.now + .seconds(20)
        while session.cards.count != sent.count {
            try #require(ContinuousClock.now < deadline, "The phone never read the cards")
            try await Task.sleep(for: .milliseconds(1))
        }
        return session.panelCardIds
    }

    @Test func listsTheStackItsUnseenCardsAndTheCardsPutAside() async throws {
        let ids = try await read([
            card("c-read", ["currentUpdateSeen": true]),
            card("c-new"),
            card("c-aside", ["minimized": true]),
            card("c-away", ["awaiting": "answer"]),
        ])
        #expect(ids == PhonePanelCardIds(stack: ["c-read", "c-new"], new: ["c-new"], putAside: ["c-aside"]))
    }

    /// The report: "I can have no cards on screen and it'll still say 2 on screen".
    @Test func listsNoStackWhereEveryCardIsPutAside() async throws {
        let ids = try await read([
            card("c-aside", ["minimized": true, "taskId": "t-1"]),
            card("c-aside-too", ["minimized": true, "taskId": "t-1"]),
        ])
        #expect(ids == PhonePanelCardIds(stack: [], new: [], putAside: ["c-aside", "c-aside-too"]))
    }
}
