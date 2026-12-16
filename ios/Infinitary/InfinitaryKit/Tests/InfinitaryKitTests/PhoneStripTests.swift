import CoreText
import Foundation
import Testing
@testable import InfinitaryKit

/// The captain's ask: "Lets update the design to try to show more of the lastest turn from both human and firstmate",
/// and the strip height rule in docs/ios.md ("Talk and tasks"): a newest round with a reply line keeps the height of
/// two one-line rounds whether or not an older round is present, while nothing shares Home's height with it.
/// Heights are the strip's at the default text size: a one-line message round is 56 points, a card round 28, and the
/// rounds stand 12 apart. Fixture: the captain's own words. Failure: a round held to one line, a strip that moves Home
/// as a long reply lands (including on a conversation's first turn), an older round drawn over the newest's room, a
/// card or Pencil view given two rounds' height, or a line cut part way through a word.
struct PhoneStripTests {
    private let font = CTFontCreateUIFontForLanguage(.system, 15, nil)!
    private let twoRounds = 124.0

    @Test func givesTheNewestRoundFiveLinesWithNothingSharingHome() {
        #expect(PhoneStrip.runsLonger(cardUp: false, pencilRoom: false))
        #expect(!PhoneStrip.runsLonger(cardUp: true, pencilRoom: false))
        #expect(!PhoneStrip.runsLonger(cardUp: false, pencilRoom: true))
        #expect(PhoneStrip.wordsLines == 2)
        #expect(PhoneStrip.replyLines(afterWords: 1) == 4)
        #expect(PhoneStrip.replyLines(afterWords: 2) == 3)
    }

    @Test func keepsTheRoomOfTwoOneLineRoundsAndDrawsTheOlderOnlyWhereItFits() {
        func room(_ newest: Double, older: Double?, reply: Bool = true, longer: Bool = true) -> PhoneStrip.Room {
            PhoneStrip.room(newest: newest, older: older, newestHasReply: reply, longer: longer, twoOneLineRounds: twoRounds, gap: 12)
        }
        #expect(room(56, older: 56) == PhoneStrip.Room(height: 124, showsOlder: true))
        // Five lines: the strip stays as tall, and the older round leaves.
        #expect(room(113, older: 56) == PhoneStrip.Room(height: 124, showsOlder: false))
        // A card round before leaves room for a reply's second line.
        #expect(room(75, older: 28) == PhoneStrip.Room(height: 124, showsOlder: true))
        // A newest card round is one row, as before.
        #expect(room(28, older: 56, reply: false) == PhoneStrip.Room(height: 96, showsOlder: true))
        // Large text: the newest round is never cut off by the room.
        #expect(room(140, older: 56) == PhoneStrip.Room(height: 140, showsOlder: false))
        // A conversation's first message round keeps two one-line rounds' height so Home stays still as the reply grows.
        #expect(room(56, older: nil) == PhoneStrip.Room(height: 124, showsOlder: false))
        #expect(room(113, older: nil) == PhoneStrip.Room(height: 124, showsOlder: false))
        #expect(room(140, older: nil) == PhoneStrip.Room(height: 140, showsOlder: false))
        // A lone card round with no reply line takes only its own row.
        #expect(room(28, older: nil, reply: false) == PhoneStrip.Room(height: 28, showsOlder: false))
        // With a card up or Apple Pencil on top, only the newest round's height is kept.
        #expect(room(56, older: nil, longer: false) == PhoneStrip.Room(height: 56, showsOlder: false))
        #expect(room(56, older: 56, longer: false) == PhoneStrip.Room(height: 56, showsOlder: false))
    }

    private func width(_ text: some StringProtocol) -> CGFloat {
        let set = NSAttributedString(string: String(text), attributes: [NSAttributedString.Key(kCTFontAttributeName as String): font])
        return CGFloat(CTLineGetTypographicBounds(CTLineCreateWithAttributedString(set), nil, nil, nil))
    }

    @Test func endsEachLineOfACutRoundOnAWholeWord() throws {
        let words = "Lets update the design to try to show more of the lastest turn from both human and firstmate"
        var cuts = 0
        for limit in [2, 3, 4] {
            for room in stride(from: width(words) / CGFloat(limit) - 7, to: 100, by: -7) {
                let lines = WholeWords.shown(words, font: font, room: room, lines: limit).split(separator: "\n").map(String.init)
                #expect(lines.count == limit, "\(limit) lines of \(room) points: \(lines)")
                for line in lines { #expect(width(line) <= room, "\(line) is wider than \(room) points") }
                let shown = lines.joined(separator: " ")
                #expect(shown.hasSuffix("…"))
                let kept = shown.dropLast()
                #expect(words.hasPrefix(kept) && words.dropFirst(kept.count).first == " ", "Cut part way through a word: \(shown)")
                // The next whole word would not fit beside the ellipsis.
                let next = words.dropFirst(kept.count + 1).prefix { $0 != " " }
                #expect(width(lines[limit - 1].dropLast() + " " + next + "…") > room, "\(shown) stops a word early")
                cuts += 1
            }
        }
        #expect(cuts > 10)
        #expect(WholeWords.shown(words, font: font, room: width(words) + 1, lines: 2) == words)
        // A message's own line break takes a line, a blank one none, and words past the last line leave an ellipsis.
        #expect(WholeWords.shown("Ship it\n\nthen tell me", font: font, room: 300, lines: 2) == "Ship it\nthen tell me")
        #expect(WholeWords.shown("Ship it\nthen tell me\nwhat broke", font: font, room: 300, lines: 2) == "Ship it\nthen tell me…")
    }
}
