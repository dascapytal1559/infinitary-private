import XCTest
@testable import InfinitaryKit

/// The question before Discard stays in view as a new card's pager takes a row of its own from the card, and nothing
/// else moves the card for it: the rule stated at `PhoneCardPane.showsWhole`, a fold opened or a body still growing
/// "must not move what the captain reads".
/// Data: a 900-point card in the 560 points an iPhone's stage gives it, the 48-point row a pager takes, and the
/// 12 points under the question's buttons.
final class PhoneQuestionHoldTests: XCTestCase {
    private typealias Reading = PhoneQuestionHold.Reading

    /// What the hold answers to each reading in turn.
    private func answers(_ readings: [Reading], moves: Bool = false) -> [Bool] {
        var hold = PhoneQuestionHold()
        return readings.map { hold.follows($0, slack: 12, moves: moves) }
    }

    func testLostRoomBringsTheQuestionBackAtEveryStepOfTheMove() {
        XCTAssertEqual(answers([
            Reading(offset: 340, room: 560, content: 900),
            Reading(offset: 340, room: 540, content: 900),
            Reading(offset: 340, room: 526, content: 900),
            Reading(offset: 360, room: 526, content: 900),
            Reading(offset: 360, room: 512, content: 900),
            Reading(offset: 388, room: 512, content: 900),
        ]), [false, true, true, true, true, false])
    }

    /// An iPhone's readings as a new card took the row, when the first scroll asked for was lost (phone run 52327440915):
    /// the room comes back by 4 points for one frame before the rest of it goes.
    func testALostScrollIsAskedForAgain() {
        XCTAssertEqual(answers([
            Reading(offset: 671.3, room: 582.7, content: 1254),
            Reading(offset: 671.3, room: 522.7, content: 1254),
            Reading(offset: 671.3, room: 526.7, content: 1254),
            Reading(offset: 671.3, room: 467.3, content: 1254),
            Reading(offset: 786.7, room: 467.3, content: 1254),
        ]), [false, true, true, true, false])
    }

    /// An iPhone's readings at Accessibility XL, as a new card took the row from a question opened after reading down the
    /// card: 3 ms after the card reached its end it stood where it was before, and the question stayed cut off. The ask is
    /// the swipe journey's, an open question "keeps its buttons in view while the card changes".
    func testAScrollUndoneAsItLandsIsAskedForAgainOnce() {
        let end = Reading(offset: 869, room: 445.3, content: 1314.3), undone = Reading(offset: 738, room: 445.3, content: 1314.3)
        XCTAssertEqual(answers([
            Reading(offset: 738, room: 576.3, content: 1314.3),
            Reading(offset: 738, room: 508.3, content: 1314.3),
            Reading(offset: 738, room: 510.7, content: 1314.3),
            undone, end, undone, end, undone,
        ]), [false, true, true, true, false, true, false, false])

        // Asked for in the update that undid it, the scroll never came, so the pane has to know which answer this is.
        var hold = PhoneQuestionHold()
        let told = [Reading(offset: 738, room: 576.3, content: 1314.3), undone, end, undone, end, undone].map { reading in
            _ = hold.follows(reading, slack: 12, moves: false)
            return hold.undone
        }
        XCTAssertEqual(told, [false, false, false, true, false, false])
    }

    /// The same run's readings as the top bar and the bottom row came back over an open question, whose scrolls to the
    /// end landed the end zone's 104 points past it.
    func testBarsComingBackLeaveNoBlankUnderTheQuestion() {
        var hold = PhoneQuestionHold()
        func answer(_ offset: Double, _ room: Double, settles: Bool) -> Bool {
            hold.follows(Reading(offset: offset, room: room, content: 1254), slack: 12, moves: false, settles: settles)
        }
        XCTAssertFalse(answer(618, 636, settles: false))
        XCTAssertFalse(answer(618, 582.7, settles: true), "The end zone still stands under the content")
        XCTAssertFalse(answer(775.7, 582.7, settles: true), "The end zone still stands under the content")
        XCTAssertTrue(answer(775.7, 582.7, settles: false), "104 points of blank stood under the buttons")
        XCTAssertFalse(answer(671.3, 582.7, settles: false))
    }

    func testRoomLostWhileTheBarsComeBackIsMadeUpOnceTheyHave() {
        var hold = PhoneQuestionHold()
        _ = hold.follows(Reading(offset: 340, room: 560, content: 900), slack: 12, moves: false)
        XCTAssertFalse(hold.follows(Reading(offset: 340, room: 512, content: 900), slack: 12, moves: false, settles: true))
        XCTAssertTrue(hold.follows(Reading(offset: 340, room: 512, content: 900), slack: 12, moves: false))
    }

    func testAGrowingBodyLeavesTheCardWhereItIsAndLetsTheQuestionGo() {
        XCTAssertEqual(answers([
            Reading(offset: 340, room: 560, content: 900),
            Reading(offset: 340, room: 560, content: 1100),
            Reading(offset: 340, room: 512, content: 1100),
        ]), [false, false, false])
    }

    func testAScrollAwayLetsTheQuestionGoUntilTheEndShowsAgain() {
        XCTAssertEqual(answers([
            Reading(offset: 340, room: 560, content: 900),
            Reading(offset: 200, room: 560, content: 900),
            Reading(offset: 200, room: 512, content: 900),
            Reading(offset: 388, room: 512, content: 900),
            Reading(offset: 388, room: 464, content: 900),
        ]), [false, false, false, false, true])
    }

    func testAFingerOrTypingKeepsTheScroll() {
        XCTAssertEqual(answers([Reading(offset: 340, room: 560, content: 900), Reading(offset: 340, room: 512, content: 900)], moves: true),
                       [false, false])
    }
}
