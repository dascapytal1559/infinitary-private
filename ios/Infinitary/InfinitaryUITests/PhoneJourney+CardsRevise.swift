import XCTest

/// The cards-revise part (scripts/phone-test-plan.ts): its test and the steps only it takes.
extension PhoneJourney {
    /// INF-2565, the captain: "when the card content gets updated, it will automatically flip to the card side, which is
    /// disruptive when the user is reading the chat thread. i don't think we should auto flip. at most we should show an
    /// indicator near the "< card" button to show there's an update".
    /// Data: a first mate card with two choices and a two-message thread, then the first mate's revision of its body,
    /// which carries its answer to the captain's question (INF-2225: a handoff line leaves the question waiting).
    /// Completion: the revision's own thread line and its answer reach the phone; the card still shows its back, Card
    /// carries the update's mark, and Card turns to a face that draws the revised body.
    /// The captain, on the revision's line: "I want these types of messages kept to one collapsed line that I can expand
    /// for more detail if I need." The body has three long headings, so the line names four places and two parts
    /// removed: closed it is one line, a tap shows all of it from its first line, and a tap on its caret closes it.
    /// Then the captain's ask that a card showing its thread still offers its minus: the thread's head carries the
    /// face's minus, with its words, and a press of it there puts the card aside, which the computer saves as minimized.
    /// Then that card and others come back on the side they were left on (PhoneJourney+CardsReturn.swift).
    /// Then a card's thread from its bar, with the dot for a new line (PhoneJourney+CardsThread.swift).
    func testRevisionKeepsTheThreadShowing() async throws {
        try await launchJoined()
        let fixture = try await home("flip-card", body: "sections")
        let title = try XCTUnwrap(fixture["title"] as? String)
        let mate = try XCTUnwrap(fixture["mate"] as? String)
        XCTAssertTrue(cardHeading(title).waitForPresence(timeout: 10), app.debugDescription)
        waitForShownBodyRevealed()
        let faceAside = app.buttons["put-aside-card"]
        XCTAssertTrue(faceAside.waitForPresence(timeout: 10), app.debugDescription)
        let asideLabel = faceAside.label
        let cue = app.buttons["thread-cue"]
        XCTAssertTrue(cue.waitForPresence(timeout: 10), app.debugDescription)
        reveal(cue); tapOnPhone(cue)
        let back = app.descendants(matching: .any).matching(identifier: "card-back").firstMatch
        XCTAssertTrue(back.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(back.staticTexts[mate].waitForPresence(timeout: 10), app.debugDescription)
        let count = app.staticTexts["thread-count"]
        XCTAssertEqual(count.label, "Thread\u{2003}2")
        picture("1-thread-open-before-revision")
        let revised = try await home("flip-card-revise")
        let added = try XCTUnwrap(revised["added"] as? String)
        let answer = try XCTUnwrap(revised["answer"] as? String)
        XCTAssertNotEqual(fixture["offerId"] as? String, revised["offerId"] as? String, "The revision kept its offer")
        // The revision's line and the answer written with it are one message, so the thread counts three on whichever
        // side shows. The line can arrive before its answer, which counts three too, so the back waits for the answer.
        let arrived = NSPredicate { _, _ in
            (count.exists && count.label == "Thread\u{2003}3" && back.staticTexts[answer].exists)
                || (cue.exists && cue.label.hasSuffix("3"))
        }
        XCTAssertEqual(waitForPhonePredicate(arrived, object: nil, timeout: 20), .completed, app.debugDescription)
        picture("2-after-revision")
        XCTAssertTrue(back.exists, "A revision turned the card back to its face while its thread showed\n\(app.debugDescription)")
        let cardButton = app.buttons["thread-return"]
        XCTAssertTrue(cardButton.exists, "The back's Card button is gone after the revision")
        XCTAssertFalse(cue.exists, "The face's latest line shows after the revision, so the card turned to its face")
        XCTAssertEqual(cardButton.value as? String, "updated", "Card carries no mark for the revision behind the thread")
        let fold = app.buttons["thread-change-fold"]
        XCTAssertTrue(fold.waitForPresence(timeout: 10), "The revision's line has no fold\n\(app.debugDescription)")
        let change = app.staticTexts["thread-change"]
        XCTAssertFalse(change.exists, "The revision's line came open")
        let closed = fold.frame.height
        XCTAssertLessThan(closed, 44, "The closed line takes more than one line")
        tapOnPhone(fold)
        XCTAssertTrue(change.waitForPresence(timeout: 10), "A tap did not open the revision's line\n\(app.debugDescription)")
        XCTAssertEqual(change.label, "Changed the text, “How long the four builds have waited”, “What the long check still has "
            + "to finish” and “Which builds another computer could take”\u{2003}2 parts removed")
        waitForSteadyTarget(fold)
        XCTAssertGreaterThan(fold.frame.height, closed * 1.5, "The open line is still cut to one line")
        let thread = app.scrollViews["card-thread"].frame
        // The fold takes taps 8 points past its line on each side.
        XCTAssertGreaterThanOrEqual(fold.frame.minY + 8, thread.minY, "Opening the line scrolled its first words away")
        XCTAssertLessThanOrEqual(fold.frame.maxY - 8, thread.maxY, "The open line's end is under the thread's foot")
        picture("3-revision-line-open")
        tapOnPhone(fold)
        XCTAssertTrue(change.waitForAbsence(timeout: 10), "A tap on the caret did not close the line\n\(app.debugDescription)")
        waitForSteadyTarget(fold)
        XCTAssertEqual(fold.frame.height, closed, accuracy: 1, "The closed line is not one line again")
        reveal(cardButton); tapOnPhone(cardButton)
        XCTAssertTrue(app.webViews.staticTexts[added].waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(cue.waitForPresence(timeout: 10), app.debugDescription)
        picture("4-face-after-revision")
        reveal(cue); tapOnPhone(cue)
        XCTAssertTrue(back.waitForPresence(timeout: 10), app.debugDescription)
        let threadAside = app.buttons["thread-put-aside"]
        XCTAssertTrue(threadAside.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(threadAside.label, asideLabel, "The thread's minus names what the face's does")
        picture("5-thread-minus")
        tapOnPhone(threadAside)
        let threadTitle = app.staticTexts.matching(identifier: "thread-title")
            .matching(NSPredicate(format: "label == %@", title)).firstMatch
        XCTAssertTrue(threadTitle.waitForAbsence(timeout: 10), "The thread's minus left the card on Home\n\(app.debugDescription)")
        let aside = try await home("card-state", method: "GET")
        let listed = (aside["cards"] as? [[String: Any]] ?? []).first { $0["title"] as? String == title }
        XCTAssertEqual(listed?["minimized"] as? Bool, true, "The thread's minus did not minimize the card on the computer")
        picture("6-after-thread-minus")
        try await returnsOnItsSide(title, reading: mate, offer: revised["offerId"] as? String)
        try await threadIconAndDot()
    }
}
