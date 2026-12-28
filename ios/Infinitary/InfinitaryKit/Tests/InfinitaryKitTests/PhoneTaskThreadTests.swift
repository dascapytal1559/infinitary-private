import Foundation
import Testing
@testable import InfinitaryKit

/// INF-996's plan, part phone-thread-tab: the phone's Thread tab reads the thread the Mac draws beside a task's record.
/// The pages are in `taskThreadPageSchema`'s shape, newest first (`src/shared/taskThread.ts`).
struct PhoneTaskThreadTests {
    private static let start = 1_798_220_000_000.0

    private func line(_ number: Int, _ who: String, _ text: String, card: String? = nil, choice: Bool = false,
                      withReply: Bool = false) -> [String: Any] {
        let at = Self.start + Double(number) * 60_000
        var line: [String: Any] = ["key": String(format: "m:%019d", number),
                                   "message": ["id": at * 1000, "who": who, "text": text, "at": at] as [String: Any]]
        if withReply {
            line["message"] = ["id": at * 1000, "who": who, "text": text, "at": at, "revision": ["withReply": true]] as [String: Any]
        }
        if let card { line["card"] = ["id": card, "title": "Which export format", "presentation": "decision", "taskKey": "INF-12"] }
        if choice { line["choice"] = true }
        return line
    }

    private func page(_ lines: [[String: Any]], more: Bool, total: Int) throws -> PhoneTaskThreadPage {
        let data = try JSONSerialization.data(withJSONObject: ["lines": Array(lines.reversed()), "more": more, "total": total] as [String: Any])
        return try JSONDecoder().decode(PhoneTaskThreadPage.self, from: data)
    }

    private func words(_ thread: PhoneTaskThread) -> [String] { thread.lines.compactMap { $0.message["text"].text } }

    @Test func anOlderPageJoinsAboveAndALaterNewestPageKeepsWhatItPushedOut() throws {
        var thread = PhoneTaskThread()
        thread.take(newest: try page([line(3, "captain", "three"), line(4, "crewmate", "four")], more: true, total: 4))
        #expect(words(thread) == ["three", "four"])
        #expect(thread.unread == 2)
        #expect(thread.cursor?["id"] as? String == "m:0000000000000000003")
        #expect(thread.cursor?["at"] as? Double == Self.start + 180_000)

        thread.take(older: try page([line(1, "captain", "one"), line(2, "crewmate", "two")], more: false, total: 4))
        #expect(words(thread) == ["one", "two", "three", "four"])
        #expect(thread.unread == 0)
        #expect(thread.cursor == nil)

        thread.take(newest: try page([line(4, "crewmate", "four"), line(5, "captain", "five")], more: true, total: 5))
        #expect(words(thread) == ["one", "two", "three", "four", "five"])
        #expect(thread.unread == 0)
    }

    /// More lines than a page holds can arrive while the phone is away. No older read would fill that gap.
    @Test func aNewestPageThatMeetsNoHeldLineStartsTheThreadAgain() throws {
        var thread = PhoneTaskThread()
        thread.take(newest: try page([line(1, "captain", "one"), line(2, "crewmate", "two")], more: false, total: 2))
        thread.take(newest: try page([line(40, "crewmate", "forty"), line(41, "crewmate", "forty-one")], more: true, total: 41))
        #expect(words(thread) == ["forty", "forty-one"])
        #expect(thread.unread == 39)
    }

    /// As on the Mac, a card's tile stands before the first words said under it, and again after other words.
    @Test func aCardsTileStandsWhereItsWordsBegin() throws {
        var thread = PhoneTaskThread()
        thread.take(newest: try page([
            line(1, "captain", "one", card: "card-format"), line(2, "crewmate", "two", card: "card-format"),
            line(3, "captain", "three"), line(4, "crewmate", "four", card: "card-format"),
        ], more: false, total: 4))
        #expect((0..<4).map { thread.cardOpening(at: $0)?.id } == ["card-format", nil, nil, "card-format"])
    }

    /// The captain, on a revision's line and the answer that came with it: "when combined with a worker response, group
    /// the two". A row keeps its number as the answer lands on its revision and as an older page joins, so the thread
    /// keeps the reader's place.
    @Test func anAnswerAndItsRevisionAreOneRowThatKeepsItsNumber() throws {
        func rows(_ thread: PhoneTaskThread) -> [String] {
            thread.messages(sending: [], task: "task-exports").enumerated().map { "\(thread.base + $0.offset) \($0.element["text"].text ?? "")" }
        }
        let asked = line(3, "captain", "Which seal fits?", card: "card-seal")
        let revised = line(4, "host", "Changed the title", card: "card-seal", withReply: true)
        var thread = PhoneTaskThread()
        thread.take(newest: try page([asked, revised], more: true, total: 4))
        #expect(rows(thread) == ["2 Which seal fits?", "3 Changed the title"])

        thread.take(newest: try page([asked, revised, line(5, "crewmate", "The 25 mm one.", card: "card-seal")], more: true, total: 5))
        #expect(rows(thread) == ["2 Which seal fits?", "3 The 25 mm one."])
        #expect(thread.messages(sending: [], task: "task-exports").last?[PhoneThreadEntries.change]["text"].text == "Changed the title")

        thread.take(older: try page([line(1, "host", "Changed the text", card: "card-tap", withReply: true),
                                     line(2, "crewmate", "The tap drips.", card: "card-tap")], more: false, total: 5))
        #expect(rows(thread) == ["1 The tap drips.", "2 Which seal fits?", "3 The 25 mm one."])
        #expect((0..<3).map { thread.cardOpening(at: $0)?.id } == ["card-tap", "card-seal", nil])
    }

    @Test func aPressReadsAsAChoiceAndASentLineShowsSendingInItsOwnTask() throws {
        var thread = PhoneTaskThread()
        thread.take(newest: try page([line(1, "captain", "CSV", card: "card-format", choice: true)], more: false, total: 1))
        var ledger = PhoneIntentLedger()
        ledger.add(.steer(task: "task-exports", text: "Keep the header row", before: 0))
        ledger.add(.steer(task: "task-other", text: "Not this one", before: 0))
        let rows = thread.messages(sending: ledger.intents, task: "task-exports")
        #expect(rows.map { $0["text"].text } == [PhoneMessages.shellConversationChose(label: "CSV"), "Keep the header row"])
        #expect(rows.map { $0["who"].text } == ["captain", "captain"])
        #expect(rows.map { $0["sending"].flag } == [false, true])
    }

    /// The captain's ask for a model chip in the thread: "so we know what intelligence we're talking to". A line typed
    /// while a switch runs waits for the next model; one typed while it waits is read by the working model.
    @Test func theThreadNamesTheModelThatReadsATypedLine() throws {
        func named(_ modelSwitch: [String: String]?) throws -> String? {
            var row: [String: Any] = ["id": "task-exports", "key": "INF-12", "projectId": "project-exports", "kind": "work",
                                      "title": "Export the ledger", "status": "working", "createdAt": Self.start,
                                      "blockedBy": [String](), "model": "anthropic/claude-opus-5-5",
                                      "modelLabel": "Claude Opus 5.5"]
            row["modelSwitch"] = modelSwitch
            let task = try JSONDecoder().decode(PhoneTask.self, from: JSONSerialization.data(withJSONObject: row))
            return PhoneRecord.threadModel(task, named: { _ in task.modelLabel ?? "" })
        }
        #expect(try named(nil) == "Claude Opus 5.5")
        #expect(try named(["running": "Claude Opus 5.5", "to": "Claude Fable 5.2", "state": "waiting"]) == "Claude Opus 5.5")
        #expect(try named(["running": "Claude Opus 5.5", "to": "Claude Fable 5.2", "state": "switching"]) == "Claude Fable 5.2")
    }

    /// INF-1122's plan, the captain's "Yes, the chip and one app line where the model changed": the computer's thread
    /// read carries that line as its own, and the phone keeps it as the app's row in its place.
    @Test func theAppsLineForAChangeOfModelStaysTheAppsRow() throws {
        let change = "You switched it from Claude Sonnet 5.6 to Claude Opus 5.6. Replies here now go to Claude Opus 5.6."
        var thread = PhoneTaskThread()
        thread.take(newest: try page([line(1, "captain", "one"), line(2, "host", change), line(3, "crewmate", "three")],
                                     more: false, total: 3))
        let rows = thread.messages(sending: [], task: "task-exports")
        #expect(rows.map { $0["who"].text } == ["captain", "host", "crewmate"])
        #expect(rows[1]["text"].text == change)
    }
}
