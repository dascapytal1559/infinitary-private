import Foundation
import Testing
@testable import InfinitaryKit

/// The captain's words: "at the moment we cant seem to bring back notes that we accidentally "Got it" on. we lose thread
/// and maybe other things." Their answer on the plan's card was both ways back; this is the quick one, an icon beside
/// each press for that press's own minute (docs/ios.md, "Talk and tasks"). The readings are the core's own
/// (`scripts/generate-phone-conversation.ts`): the conversation once a note was pressed, and once it was brought back.
struct PhoneNoteReturnTests {
    private struct Reading: Decodable {
        let notePressed: Pressed
        let noteReturned: PhoneConversationPage
        struct Pressed: Decodable { let after: After }
        struct After: Decodable { let page: PhoneConversationPage }
    }

    private static let reading: Reading = {
        let url = Bundle.module.url(forResource: "PhoneConversation.generated", withExtension: "json", subdirectory: "Fixtures")!
        return try! JSONDecoder().decode(Reading.self, from: Data(contentsOf: url))
    }()

    private func press(_ page: PhoneConversationPage) throws -> PhoneConversationRound {
        try #require(page.rounds.first { $0.kind == .choice && $0.you == "Got it" })
    }

    @Test func aPressOffersItsNoteForItsOwnMinuteOnly() throws {
        let page = Self.reading.notePressed.after.page
        let round = try press(page)
        let note = try #require(round.card)
        #expect(note.title == "Usage this week")
        let at = { (ms: Double) in Date(timeIntervalSince1970: (round.at + ms) / 1000) }
        #expect(PhoneNoteReturn.revertible(round, now: at(0)) == note.id)
        #expect(PhoneNoteReturn.revertible(round, now: at(60_000)) == note.id)
        #expect(PhoneNoteReturn.revertible(round, now: at(60_001)) == nil)
        #expect(PhoneNoteReturn.nextEnd(page.rounds, now: at(59_000)) == .milliseconds(1_001))
        #expect(PhoneNoteReturn.nextEnd(page.rounds, now: at(60_001)) == nil)
    }

    /// The first conversation holds a decision's Approve and build and lines typed under cards, none of which comes back.
    @Test func onlyAPressOfGotItOffersAReturn() {
        let page = Self.reading.notePressed.after.page
        let offered = page.rounds.filter { PhoneNoteReturn.revertible($0, now: Date(timeIntervalSince1970: $0.at / 1000)) != nil }
        #expect(page.rounds.contains { $0.kind == .choice && $0.you == "Approve and build" })
        #expect(offered.map(\.you) == ["Got it"])
    }

    @Test func aReturnedNotesPressReadsRevertedAndOffersNothingMore() throws {
        let round = try press(Self.reading.noteReturned)
        #expect(round.takenBack)
        #expect(PhoneNoteReturn.revertible(round, now: Date(timeIntervalSince1970: round.at / 1000)) == nil)
    }
}
