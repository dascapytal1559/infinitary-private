import Foundation
import Testing
@testable import InfinitaryKit

/// INF-3764: Tasks showing Done reads the closed rows the phone's first board read left out (`readClosedRows`). Done
/// asks once and stays open, so those rows must arrive through a task change or a reconnect. Android's
/// `PhoneSessionTest` holds the same.
@MainActor @Suite struct PhoneClosedRowsTests {
    /// The sample home's end of one connection. It answers the board without its done row, as a computer listing
    /// `board-without-closed` does, answers a read for every row at once or, while `holdsWhole`, at `answerWholeRead`,
    /// and pushes a task change.
    final class Computer: PhoneSocket, @unchecked Sendable {
        private let base: PhoneCutReadTests.Computer
        private let lock = NSLock()
        private let holdsWhole: Bool
        private var lighterBoard: [String: Any] = [:], wholeBoard: [String: Any] = [:]
        private var wholeRead: Any?
        var wholeReadOut: Bool { lock.withLock { wholeRead != nil } }
        init(replays: Bool = true, holdsWhole: Bool = false) {
            base = PhoneCutReadTests.Computer(replays: replays); self.holdsWhole = holdsWhole
        }

        func send(_ message: URLSessionWebSocketTask.Message) async throws {
            guard case .string(let text) = message,
                  let frame = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any] else { return }
            guard frame["channel"] as? String == PhoneRequest.board.rawValue else { return try await base.send(message) }
            let id = frame["id"] ?? 0
            let lighter = ((frame["args"] as? [Any])?.first as? [String: Any])?["closed"] as? Bool == false
            // The sample's own board, and the same without its done row, naming it under Done.
            let read = try await readSampleBoard()
            let tasks = read["tasks"] as? [[String: Any]] ?? []
            let done = tasks.filter { $0["status"] as? String == "done" }
            var leftOut = read
            leftOut["tasks"] = tasks.filter { $0["status"] as? String != "done" }
            leftOut["closedLeftOut"] = ["done": Dictionary(grouping: done.compactMap { $0["id"] as? String }) { _ in "p-sample" }]
            lock.withLock { lighterBoard = leftOut; wholeBoard = read; if !lighter { wholeRead = id } }
            if lighter { try say(["t": "result", "id": id, "ok": true, "value": leftOut]) } else if !holdsWhole { try answerWholeRead() }
        }

        private func readSampleBoard() async throws -> [String: Any] {
            let ask = ["t": "invoke", "id": -1, "channel": PhoneRequest.board.rawValue, "args": [Any]()] as [String: Any]
            let probe = PhoneSampleHome()
            let probing = probe.connect()
            try await probing.send(.string(String(decoding: try JSONSerialization.data(withJSONObject: ask), as: UTF8.self)))
            guard case .string(let text) = try await probing.receive(),
                  let answer = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any],
                  let board = answer["value"] as? [String: Any] else { throw PhoneError.invalidReply }
            return board
        }

        /// Task GDN-4 starts: one row changed, pushed as a delta on the lighter board's version.
        func pushTaskChange() throws -> String {
            let (seq, row, projects) = try lock.withLock { () throws -> (Int, [String: Any], Any) in
                guard let seq = lighterBoard["seq"] as? Int,
                      var row = (lighterBoard["tasks"] as? [[String: Any]])?.first(where: { $0["id"] as? String == "sample-4" })
                else { throw PhoneError.invalidReply }
                row["status"] = "active"; row["activity"] = "running"
                let changed = (wholeBoard["tasks"] as? [[String: Any]] ?? []).map { $0["id"] as? String == "sample-4" ? row : $0 }
                wholeBoard["tasks"] = changed; wholeBoard["seq"] = seq + 1
                return (seq, row, lighterBoard["projects"] ?? [Any]())
            }
            try say(["t": "push", "seq": 1, "channel": "inf:tasks:delta",
                     "payload": ["baseSeq": seq, "seq": seq + 1, "upserts": [row], "removed": [String](), "projects": projects,
                                 "links": ["added": [Any](), "removed": [Any]()]]])
            return row["id"] as? String ?? ""
        }

        /// The read's answer: every row, with a change pushed since already in it.
        func answerWholeRead() throws {
            let (id, board) = lock.withLock { (wholeRead, wholeBoard) }
            try say(["t": "result", "id": id ?? 0, "ok": true, "value": board])
        }

        private func say(_ frame: [String: Any]) throws {
            base.deliver(String(decoding: try JSONSerialization.data(withJSONObject: frame), as: UTF8.self))
        }
        func receive() async throws -> URLSessionWebSocketTask.Message { try await base.receive() }
        func sendPing(pongReceiveHandler: @escaping @Sendable (Error?) -> Void) { base.sendPing(pongReceiveHandler: pongReceiveHandler) }
        func cancel(with closeCode: URLSessionWebSocketTask.CloseCode, reason: Data?) { base.cancel(with: closeCode, reason: reason) }
        var closeCode: URLSessionWebSocketTask.CloseCode { .invalid }
    }

    private func until(_ what: String, _ done: () -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(20)
        while !done() {
            try #require(ContinuousClock.now < deadline, "Waited too long for \(what)")
            try await Task.sleep(for: .milliseconds(1))
        }
    }

    private func session(_ computers: Computer...) -> ReadOnlySession {
        var dials = computers
        return ReadOnlySession(mac: JoinedMac(addresses: [], pin: String(repeating: "a", count: 43), deviceID: "phone-1", name: "Studio"),
                               phone: nil, sampleHome: nil, dialer: { dials.removeFirst() })
    }

    /// INF-437: a change brings no closed row, so the read still answers and the change folds onto its answer.
    @Test func doneRowsAskedForWhileATaskChangesStillArrive() async throws {
        let computer = Computer(holdsWhole: true)
        let session = session(computer)
        session.start()
        defer { session.stop() }
        try await until("the board without its done row") { session.board?.closedLeftOut != nil }
        #expect(session.board?.tasks.contains { $0.id == "sample-2" } == false)

        session.readClosedRows()
        try await until("the read for every row") { computer.wholeReadOut }
        let changed = try computer.pushTaskChange()
        try computer.answerWholeRead()
        // Answers come in order, so once this one is read the change and the read's answer have been too.
        _ = try await session.ask(.thread, [.string("sample-photo")])

        #expect(session.board?.tasks.first { $0.id == changed }?.status == "active", "The change shows")
        #expect(session.board?.tasks.contains { $0.id == "sample-2" } == true, "The done row the read asked for shows")
        #expect(session.board?.closedLeftOut == nil, "The board holds every row")
    }

    /// INF-461: a read of the closed rows that a cut left unanswered, or one asked for while away, reads them on the next
    /// connection, whichever catch-up it brings.
    @Test(arguments: [true, false], [true, false])
    func doneRowsNotReadBeforeAReconnectArriveAfterIt(replays: Bool, askedAway: Bool) async throws {
        let first = Computer(holdsWhole: true), second = Computer(replays: replays)
        let session = session(first, second)
        session.start()
        defer { session.stop() }
        try await until("the first reads") { session.readsCurrent }
        #expect(session.board?.closedLeftOut != nil)
        if !askedAway {
            session.readClosedRows()
            try await until("the read for every row") { first.wholeReadOut }
        }

        session.stop()
        if askedAway { session.readClosedRows() }
        session.start()
        try await until("the return") { session.readsCurrent }
        // Answers come in order, so every read the welcome sent has answered once this one has.
        _ = try await session.ask(.thread, [.string("sample-photo")])
        #expect(session.board?.tasks.contains { $0.id == "sample-2" } == true, "The done row shows")
        #expect(session.board?.closedLeftOut == nil, "The board holds every row")
    }
}
