import XCTest

/// The cards-waiting part (scripts/phone-test-plan.ts): its test and the steps only it takes.
extension PhoneJourney {
    /// INF-396, the captain: "after I have respond with my concerns to the card is it's no longer under my decision. It's
    /// now kind of waiting for the workers, waiting for other cards to be ready" (docs/card-threads.md, "A card that waits
    /// for work").
    /// Data: two first mate decisions and two running tasks (tests/helpers/phoneCardWaits.ts); the captain's concern under
    /// the first card, and the first mate's answer, which names the first task, then the second, for both cards.
    /// Completion: a wait that begins while the captain is on Tasks takes both cards off Home, and both rows leave Waiting
    /// on you for Queued, each saying what it waits for; a row opens its card; once the task closes both cards are back on
    /// the stack, asking. A wait that begins while the card is read leaves it in front, saying so on its face and in its
    /// thread. With Swipe to decide on, a choice thrown on one waiting card reaches the computer though the captain leaves
    /// Home and opens the other within its Undo, and so does a choice tapped on that other.
    func testCardWaitsForWork() async throws {
        try await launchJoined()
        let fixture = try await home("card-waits-fixture")
        let title = try XCTUnwrap(fixture["title"] as? String)
        let other = try XCTUnwrap(fixture["other"] as? String)
        let main = try XCTUnwrap(fixture["main"] as? String)
        let choice = try XCTUnwrap(fixture["choice"] as? String)
        let otherChoice = try XCTUnwrap(fixture["otherChoice"] as? String)
        let ids = try XCTUnwrap(fixture["rows"] as? [String])
        let rows = ids.map { app.buttons["task-\($0)"] }
        let waiting = app.staticTexts["group-waiting"], queued = app.staticTexts["group-queued"]
        let cue = app.buttons["thread-cue"]
        tab("Tasks")
        for row in rows {
            XCTAssertTrue(row.waitForPresence(timeout: 20), app.debugDescription)
            XCTAssertLessThan(waiting.frame.minY, row.frame.minY, "\(row.label) is under Waiting on you before the reply")
        }
        picture("0-tasks-before-the-reply")
        tab("Home")
        showCard(title)
        waitForShownBodyRevealed()

        // The captain leaves Home before the answer comes, so the card last shown there is no longer read.
        tab("Tasks")
        let first = try await answerCardWaits()
        for row in rows {
            let named = NSPredicate { _, _ in row.exists && row.label.contains(first.waits) }
            XCTAssertEqual(waitForPhonePredicate(named, object: nil, timeout: 20), .completed, "\(first.waits)\n\(app.debugDescription)")
            XCTAssertLessThan(queued.frame.minY, row.frame.minY, "\(row.label) is under Queued while it waits")
        }
        XCTAssertFalse(waiting.exists, "Nothing is left under Waiting on you\n\(app.debugDescription)")
        try await appearances("3-tasks-while-they-wait", showing: rows[0])
        tab("Home")
        XCTAssertTrue(cardHeading(title).waitForAbsence(timeout: 10), app.debugDescription)
        XCTAssertFalse(cardHeading(other).exists, app.debugDescription)

        openWaitingCard(rows[0], title, choice)
        picture("4-opened-from-its-row")
        _ = try await home("card-waits-end")
        let back = NSPredicate { _, _ in cue.exists && cue.value as? String != first.line }
        XCTAssertEqual(waitForPhonePredicate(back, object: nil, timeout: 20), .completed, app.debugDescription)
        showCard(other)
        tab("Tasks")
        for row in rows {
            let asks = NSPredicate { _, _ in waiting.exists && row.exists && waiting.frame.minY < row.frame.minY && !row.label.contains(first.waits) }
            XCTAssertEqual(waitForPhonePredicate(asks, object: nil, timeout: 20), .completed, app.debugDescription)
        }
        picture("5-tasks-once-the-work-ended")

        // The second wait begins while the captain reads the card.
        tab("Home")
        showCard(title)
        waitForShownBodyRevealed()
        let second = try await answerCardWaits()
        XCTAssertTrue(cue.waitForPresence(timeout: 20), app.debugDescription)
        let says = NSPredicate { _, _ in cue.exists && cue.value as? String == second.line }
        XCTAssertEqual(waitForPhonePredicate(says, object: nil, timeout: 20), .completed, app.debugDescription)
        XCTAssertTrue(cardHeading(title).exists, "The card being read was pulled away\n\(app.debugDescription)")
        XCTAssertTrue(app.buttons[choice].isEnabled, app.debugDescription)
        try await appearances("1-read-card-stays", showing: cue)
        reveal(cue); tapOnPhone(cue)
        let foot = app.staticTexts["thread-waiting"]
        XCTAssertTrue(foot.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(foot.label, second.line)
        // The card turns over to its thread, so the picture waits for the turn to end.
        waitForSteadyTarget(foot)
        picture("2-thread-says-what-it-waits-for")

        turnOnSwipeToDecide()
        openWaitingCard(rows[0], title, choice)
        throwCard(right: true, from: cardHeading(title))
        XCTAssertTrue(app.buttons["swipe-undo"].firstMatch.waitForPresence(timeout: 10),
                      "The throw is held for Undo: \(app.debugDescription)")
        // Within that Undo the captain leaves Home and opens the other waiting card, which takes the first one's place.
        openWaitingCard(rows[1], other, otherChoice)
        try await waitForChosen([main, nil])
        tapOnPhone(app.buttons[otherChoice])
        try await waitForChosen([main, otherChoice])
    }

    private func answerCardWaits() async throws -> (waits: String, line: String) {
        let answered = try await home("card-waits-answer")
        return (try XCTUnwrap(answered["waits"] as? String), try XCTUnwrap(answered["line"] as? String))
    }

    /// Opens a waiting card from its Tasks row and waits for its body and choices, which fade in, to hold still.
    private func openWaitingCard(_ row: XCUIElement, _ title: String, _ choice: String) {
        tab("Tasks")
        tapOnPhone(row)
        XCTAssertTrue(cardHeading(title).waitForPresence(timeout: 20), app.debugDescription)
        XCTAssertTrue(app.buttons[choice].waitForPresence(timeout: 10), app.debugDescription)
        waitForShownBodyRevealed()
        waitForSteadyTarget(app.buttons[choice])
        XCTAssertTrue(app.buttons[choice].isEnabled, app.debugDescription)
    }

    private func turnOnSwipeToDecide() {
        tapOnPhone(app.buttons["phone-settings"])
        showThisPhoneSide()
        let appearance = app.buttons["phone-settings-appearance"]
        XCTAssertTrue(appearance.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(appearance)
        let toggle = app.switches["phone-swipe-to-decide"].firstMatch
        XCTAssertTrue(toggle.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(toggle)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "value == '1'"), object: toggle, timeout: 10),
                       .completed, app.debugDescription)
        closeComputerDetails()
    }

    /// Waits until the computer holds these choices, in the rows' order; nil for a card still open.
    private func waitForChosen(_ expected: [String?]) async throws {
        let deadline = Date().addingTimeInterval(15)
        var held: [String?] = []
        repeat {
            let state = try await home("card-waits-chosen")
            held = try XCTUnwrap(state["chosen"] as? [Any]).map { $0 as? String }
            if held == expected { return }
            try await Task.sleep(for: .milliseconds(300))
        } while Date() < deadline
        XCTFail("The computer holds \(held), not \(expected)\n\(app.debugDescription)")
    }
}
