import Foundation
import Testing
@testable import InfinitaryKit

/// The Advocate's guess switch and its marks on the phone (docs/card-authoring.md, "The advocate's mark"): one switch
/// shared with the computer, a mark for the exact version guessed only, and nothing where the computer has no switch.
@MainActor @Suite struct PhoneAdvocateGuessTests {
    /// A first mate's computer whose switch answers `view`; the sample home answers every other read.
    final class Computer: PhoneSocket, @unchecked Sendable {
        private let home = PhoneSampleHome(), socket: PhoneSampleSocket
        private let changes: [String]
        private(set) var asked = 0, set: [Bool] = []
        init(changes: [String] = ["advocate-guess"]) { self.changes = changes; socket = home.connect() }

        static var mark: [String: Any] {
            ["cardId": "card-search", "offerId": "offer-2", "percent": 86, "notSure": false,
             "fields": [["field": "scope", "value": "both"]], "action": "go"]
        }

        func send(_ message: URLSessionWebSocketTask.Message) async throws {
            guard case .string(let text) = message,
                  let frame = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any] else { return }
            let channel = frame["channel"] as? String
            if frame["t"] as? String == "hello" {
                say(["t": "welcome", "epoch": "advocate", "seq": 0, "catchUp": "reload", "access": "full",
                     "protocolVersion": PhoneContract.version, "changes": changes])
            } else if channel == PhoneRequest.advocateGuess.rawValue {
                asked += 1
                answer(frame, ["on": true, "marks": [Self.mark]])
            } else if channel == PhoneRequest.advocateGuessSet.rawValue {
                let on = (frame["args"] as? [Bool])?.first ?? false
                set.append(on)
                answer(frame, ["on": on, "marks": on ? [Self.mark] : []])
            } else { try await socket.send(message) }
        }
        private func answer(_ frame: [String: Any], _ value: [String: Any]) {
            say(["t": "result", "id": frame["id"] ?? 0, "ok": true, "value": value])
        }
        func say(_ frame: [String: Any]) {
            socket.deliver(String(decoding: (try? JSONSerialization.data(withJSONObject: frame)) ?? Data(), as: UTF8.self))
        }
        func receive() async throws -> URLSessionWebSocketTask.Message { try await socket.receive() }
        func sendPing(pongReceiveHandler: @escaping @Sendable (Error?) -> Void) { socket.sendPing(pongReceiveHandler: pongReceiveHandler) }
        func cancel(with closeCode: URLSessionWebSocketTask.CloseCode, reason: Data?) { socket.cancel(with: closeCode, reason: reason) }
        var closeCode: URLSessionWebSocketTask.CloseCode { .invalid }
    }

    private func session(_ computer: Computer) -> ReadOnlySession {
        ReadOnlySession(mac: JoinedMac(addresses: [], pin: String(repeating: "a", count: 43), deviceID: "phone-1", name: "Studio"),
                        phone: nil, sampleHome: nil, dialer: { computer })
    }
    private func until(_ why: String, _ holds: () -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(20)
        while !holds() {
            try #require(ContinuousClock.now < deadline, "\(why)")
            try await Task.sleep(for: .milliseconds(1))
        }
    }
    private func card(_ offer: String) throws -> PhoneCard {
        try PhoneCard(PhoneJSON.read(["id": "card-search", "title": "Plan the search page", "author": "firstmate",
                                      "body": "<p>Pick what it searches.</p>", "actions": [Any](), "offerId": offer] as [String: Any]))
    }

    @Test func onlyTheVersionGuessedIsMarkedInTheWordsTheMacReadsOut() async throws {
        let computer = Computer(), session = session(computer)
        session.start()
        defer { session.stop() }
        try await until("The phone never read the switch") { session.advocateGuess?.isOn == true }
        let guess = try #require(session.advocateGuess)
        #expect(guess.mark(for: try card("offer-2"))?.action == "go")
        #expect(guess.mark(for: try card("offer-1")) == nil)
        let drawn = guess.frameValue(for: try card("offer-2"))
        #expect(drawn["on"].flag)
        #expect(drawn["mark"]["percent"].numeric == 86)
        #expect(drawn["mark"]["say"].text == "Your advocate's guess, 86% sure")
        #expect(drawn["mark"]["sayAlone"].text == "Your advocate's guess")
        // Another version keeps the mark's room, since the switch is on, and draws none.
        #expect(guess.frameValue(for: try card("offer-1"))["on"].flag)
        #expect(guess.frameValue(for: try card("offer-1"))["mark"]["percent"].numeric == nil)
    }

    @Test func theSwitchTurnedOnEitherSideHoldsOnBoth() async throws {
        let computer = Computer(), session = session(computer)
        session.start()
        defer { session.stop() }
        try await until("The phone never read the switch") { session.advocateGuess?.isOn == true }
        try await until("The phone may not change it yet") { session.canChange }
        try await session.setAdvocateGuess(false)
        #expect(computer.set == [false])
        #expect(session.advocateGuess == PhoneAdvocateGuess(try PhoneJSON.read(["on": false, "marks": []] as [String: Any])))

        // Turned back on at the computer, which pushes it with its marks.
        computer.say(["t": "push", "seq": 1, "channel": PhoneContract.advocateGuessPush, "payload": ["on": true, "marks": [Computer.mark]]])
        try await until("The computer's change never arrived") { session.advocateGuess?.marks.count == 1 }
    }

    @Test func aComputerWithoutTheSwitchIsNeverAskedForIt() async throws {
        let computer = Computer(changes: []), session = session(computer)
        session.start()
        defer { session.stop() }
        try await until("The phone never reached the computer") { session.contact == "in-reach" && session.canChange }
        #expect(computer.asked == 0)
        #expect(!session.homeGuesses)
    }
}
