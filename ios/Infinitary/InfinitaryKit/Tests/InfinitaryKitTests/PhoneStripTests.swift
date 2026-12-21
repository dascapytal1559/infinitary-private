import Testing
@testable import InfinitaryKit

/// The captain's asks: "Lets update the design to try to show more of the lastest turn from both human and firstmate"
/// (INF-220), then INF-271's plan, "Show both latest messages whole on Home, with a Minimize button", and the strip
/// rules in docs/ios.md ("Talk and tasks"): both newest messages whole with a card up or not, the room of two one-line
/// rounds kept with no card up, scrolling past a quarter of the screen, and a button shown while a message runs past one
/// line or while minimized. Heights are the strip's at the default text size: a one-line message round is 56 points, a
/// card round 28, and the rounds stand 12 apart; 852 points is an iPhone 17's screen. Fixture: the captain's own words.
/// Failure: a newest round held to a limit, a strip that moves Home as a long reply lands (including on a conversation's
/// first turn), an older round drawn over the newest's room, a card or Pencil view given two rounds' height, a round
/// taller than a quarter of the screen that does not stop growing, or a button hidden while minimized.
struct PhoneStripTests {
    private let twoRounds = 124.0
    private let line = 18.0

    @Test func stopsTheNewestExchangeAtAQuarterOfTheScreenInWholeLines() {
        // 852 / 4 = 213 points, 11 whole lines of 18 = 198.
        #expect(PhoneStrip.tallest(screen: 852, line: line, twoOneLineRounds: twoRounds) == 198)
        // An iPad's 1366-point screen: 341.5 points, 18 lines of 18 = 324.
        #expect(PhoneStrip.tallest(screen: 1366, line: line, twoOneLineRounds: twoRounds) == 324)
        // Large text: a quarter of the screen never takes less than the two one-line rounds' room.
        #expect(PhoneStrip.tallest(screen: 852, line: 60, twoOneLineRounds: 260) == 260)
        // Before a line is measured, the quarter itself stands.
        #expect(PhoneStrip.tallest(screen: 852, line: 0, twoOneLineRounds: twoRounds) == 213)
    }

    @Test func showsTheButtonWhileAMessageRunsPastOneLineOrWhileMinimized() {
        #expect(!PhoneStrip.showsButton(runsPastOneLine: false, minimized: false))
        #expect(PhoneStrip.showsButton(runsPastOneLine: true, minimized: false))
        #expect(PhoneStrip.showsButton(runsPastOneLine: false, minimized: true))
        #expect(PhoneStrip.showsButton(runsPastOneLine: true, minimized: true))
        // The reply gives up about 32 points for it, in a 44-point touch area.
        #expect(PhoneStrip.buttonRoom == 32)
        #expect(PhoneStrip.buttonTouch == 44)
    }

    @Test func keepsTheRoomOfTwoOneLineRoundsAndDrawsTheOlderOnlyWhereItFits() {
        let tallest = PhoneStrip.tallest(screen: 852, line: line, twoOneLineRounds: twoRounds)
        func room(_ newest: Double, older: Double?, reply: Bool = true, alone: Bool = false) -> PhoneStrip.Room {
            PhoneStrip.room(newest: newest, older: older, newestHasReply: reply, alone: alone, twoOneLineRounds: twoRounds, gap: 12, tallest: tallest)
        }
        #expect(room(56, older: 56) == PhoneStrip.Room(height: 124, showsOlder: true))
        // A round whole at six lines (113 points) keeps its room, and the older round leaves it.
        #expect(room(113, older: 56) == PhoneStrip.Room(height: 124, showsOlder: false))
        // A card round before leaves room for a reply's second line.
        #expect(room(75, older: 28) == PhoneStrip.Room(height: 124, showsOlder: true))
        // A newest card round is one row, as before.
        #expect(room(28, older: 56, reply: false) == PhoneStrip.Room(height: 96, showsOlder: true))
        // Whole messages taller than two rounds grow the strip to hold them.
        #expect(room(140, older: 56) == PhoneStrip.Room(height: 140, showsOlder: false))
        // A conversation's first message round keeps two one-line rounds' height so Home stays still as the reply grows.
        #expect(room(56, older: nil) == PhoneStrip.Room(height: 124, showsOlder: false))
        #expect(room(113, older: nil) == PhoneStrip.Room(height: 124, showsOlder: false))
        #expect(room(140, older: nil) == PhoneStrip.Room(height: 140, showsOlder: false))
        // A lone card round with no reply line takes only its own row.
        #expect(room(28, older: nil, reply: false) == PhoneStrip.Room(height: 28, showsOlder: false))
        // Past a quarter of the screen the height holds and the round scrolls, with either an older round or none.
        #expect(room(400, older: 56) == PhoneStrip.Room(height: tallest, showsOlder: false))
        #expect(room(400, older: nil) == PhoneStrip.Room(height: tallest, showsOlder: false))
    }

    @Test func givesTheNewestRoundAloneItsOwnHeightWithACardUpMinimizedOrPencilOnTop() {
        let tallest = 198.0
        func room(_ newest: Double, older: Double? = 56) -> PhoneStrip.Room {
            PhoneStrip.room(newest: newest, older: older, newestHasReply: true, alone: true, twoOneLineRounds: twoRounds, gap: 12, tallest: tallest)
        }
        // Whole, a card does not cut the exchange to a line each, and never takes two rounds' height.
        #expect(room(56) == PhoneStrip.Room(height: 56, showsOlder: false))
        #expect(room(113) == PhoneStrip.Room(height: 113, showsOlder: false))
        // The same quarter of the screen ends it.
        #expect(room(400) == PhoneStrip.Room(height: 198, showsOlder: false))
    }
}
