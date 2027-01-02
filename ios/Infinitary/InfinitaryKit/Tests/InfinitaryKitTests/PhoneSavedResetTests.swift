import Foundation
import Testing
@testable import InfinitaryKit

/// The approved phone Intelligence review: only a writable phone may use one reset on the chosen computer, once.
@MainActor @Suite struct PhoneSavedResetTests {
    /// The same account id on two computers makes dropping the device id spend the wrong computer's reset.
    private final class Computer: PhoneSocket, @unchecked Sendable {
        let home = PhoneSampleHome()
        private let socket: PhoneSampleSocket
        private let access: String, supported: Bool
        private let lock = NSLock()
        private var sent: [PhoneJSON] = []
        /// The saved resets the reading counts, none once one is used.
        private var available = 2
        var requests: [PhoneJSON] { lock.withLock { sent } }
        let held = AsyncStream<Int>.makeStream()

        init(access: String, supported: Bool) {
            self.access = access
            self.supported = supported
            socket = home.connect()
        }

        func send(_ message: URLSessionWebSocketTask.Message) async throws {
            guard case .string(let text) = message,
                  let frame = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any] else { return }
            if frame["t"] as? String == "hello" {
                try say(["t": "welcome", "epoch": "allowance", "seq": 0, "catchUp": "reload", "access": access,
                         "protocolVersion": PhoneContract.version, "changes": supported ? ["use-saved-reset"] : []])
                return
            }
            guard let id = frame["id"] as? Int else { return try await socket.send(message) }
            let account: [String: Any] = ["id": "acct_personal", "label": "Personal", "providerId": "openai-codex",
                                          "kind": "subscription_oauth", "enabled": true, "connected": true, "pinned": false, "createdAt": 1]
            let reading: [String: Any] = ["provider": "codex", "label": "Codex", "accountId": "acct_personal", "status": "ok",
                                          "stale": false, "windows": [["id": "weekly", "label": "weekly", "percentRemaining": 12]],
                                          "savedResets": ["available": lock.withLock { available }, "applicable": 1]]
            let quota: [String: Any] = ["providers": [reading], "fetchedAt": 1_798_000_000_000, "generatedAt": "2026-12-23T13:46:40Z"]
            let answer: Any
            switch frame["channel"] as? String {
            case PhoneRequest.accounts.rawValue: answer = [account]
            case PhoneRequest.quota.rawValue: answer = quota
            case PhoneRequest.providers.rawValue: answer = [Any]()
            case PhoneRequest.firstmateAccount.rawValue: answer = NSNull()
            case PhoneRequest.devicesShown.rawValue: answer = ["shown": true]
            case PhoneRequest.deviceSignIns.rawValue:
                let signIns: [String: Any] = ["accounts": [account], "providers": [Any](), "quota": quota]
                let device: [String: Any] = ["deviceId": "builder", "name": "Builder Mac", "onThisMac": false, "reach": "in-reach",
                                             "savedReset": true, "flows": [Any](), "signIns": signIns]
                answer = [device]
            case "inf:accounts:use-saved-reset":
                let args = try PhoneJSON.read(frame["args"] ?? NSNull())
                let first = lock.withLock { sent.append(args); return sent.count == 1 }
                if first && supported && access == "full" { held.continuation.yield(id); return }
                lock.withLock { available = 0 }
                answer = ["outcome": "used", "left": 0]
            default: return try await socket.send(message)
            }
            try say(["t": "result", "id": id, "ok": true, "value": answer])
        }

        func say(_ frame: [String: Any]) throws {
            socket.deliver(String(decoding: try JSONSerialization.data(withJSONObject: frame), as: UTF8.self))
        }
        func receive() async throws -> URLSessionWebSocketTask.Message { try await socket.receive() }
        func sendPing(pongReceiveHandler: @escaping @Sendable (Error?) -> Void) { socket.sendPing(pongReceiveHandler: pongReceiveHandler) }
        func cancel(with closeCode: URLSessionWebSocketTask.CloseCode, reason: Data?) { socket.cancel(with: closeCode, reason: reason) }
        var closeCode: URLSessionWebSocketTask.CloseCode { .invalid }
    }

    @Test(.timeLimit(.minutes(1))) func confirmsOnceWithoutStartingSignInAndKeepsTheReplyOffPage() async throws {
        let app = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent().appending(path: "InfinitaryApp")
        let script = try String(contentsOf: app.appending(path: "SettingsWords.generated.js"), encoding: .utf8)
        for (access, supported) in [("full", true), ("read", true), ("full", false)] {
            let computer = Computer(access: access, supported: supported)
            let session = ReadOnlySession(mac: computer.home.mac, phone: nil, sampleHome: nil, dialer: { computer })
            let settings = PhoneSettings(session: session, script: script)
            let (contact, ready) = AsyncStream<Void>.makeStream()
            session.onReached = { ready.yield(); ready.finish() }
            session.start()
            defer { session.stop() }
            var reached = contact.makeAsyncIterator()
            try #require(await reached.next() != nil)
            await settings.refresh(.intelligence)
            let groups = try #require(settings.intelligence?.groups)
            let own = try #require(groups.first { $0.id == "home" }?.rows.first)
            let other = try #require(groups.first { $0.id == "builder" }?.rows.first)
            let panel = try #require(other.resets)
            #expect(computer.requests.isEmpty)
            guard access == "full", supported else {
                #expect(!settings.canUseSavedReset)
                await settings.useSavedReset(other, in: "builder")
                #expect(computer.requests.isEmpty)
                continue
            }
            try #require(settings.canUseSavedReset)
            let key = other.resetKey(in: "builder")
            let use = Task { await settings.useSavedReset(other, in: "builder") }
            var pending = computer.held.stream.makeAsyncIterator()
            let id = try #require(await pending.next())
            #expect(settings.changing.contains(key))
            // Codex may take the computer a minute for each step, so the use never counts as an answer that is late.
            #expect(!session.awaitsAnswer)
            await settings.useSavedReset(other, in: "builder")
            let remote = PhoneJSON.array([.string("acct_personal"), .object(["deviceId": .string("builder")])])
            #expect(computer.requests == [remote])
            try computer.say(["t": "result", "id": id, "ok": false, "error": "Codex is not signed in to Personal yet."])
            await use.value
            await settings.refresh(.intelligence)
            #expect(!settings.changing.contains(key))
            let refusal = try #require(settings.resetAnswers[key])
            #expect(refusal.danger && refusal.text.contains(panel.computer))
            settings.leftIntelligence(showing: ["home", "builder"])
            #expect(settings.resetAnswers[key] == refusal)
            await settings.useSavedReset(own, in: "home")
            #expect(computer.requests == [remote, .array([.string("acct_personal")])])
            let used = own.resetKey(in: "home")
            #expect(settings.resetAnswers[used]?.danger == false)
            #expect(settings.resetAnswers[key] == refusal)
            // With the last reset used no review is left to take an answer away, so leaving the computer shown does.
            #expect(settings.intelligence?.groups.allSatisfy { $0.rows.allSatisfy { $0.resets == nil } } == true)
            settings.leftIntelligence(showing: ["home"])
            #expect(settings.resetAnswers[used] == nil)
            #expect(settings.resetAnswers[key] == refusal)
            settings.clearResetAnswer(key)
            #expect(settings.resetAnswers[key] == nil)
        }
    }
}
