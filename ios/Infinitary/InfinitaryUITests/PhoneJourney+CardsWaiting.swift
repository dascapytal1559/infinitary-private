import XCTest

/// The cards-waiting part (scripts/phone-test-plan.ts): its test and the steps only it takes.
extension PhoneJourney {
    /// INF-396, the captain: "after I have respond with my concerns to the card is it's no longer under my decision. It's
    /// now kind of waiting for the workers, waiting for other cards to be ready" (docs/card-threads.md, "A card that waits
    /// for work").
    /// Data: two first mate decisions and one running task (tests/helpers/phoneCardWaits.ts); the captain's concern under
    /// the first card, and the first mate's answer, which names that task for both.
    /// Completion: both rows leave Waiting on you for Queued, each saying what it waits for; the card being read stays in
    /// front with its choices and says so on its face and in its thread, until the captain moves on from it; its row opens
    /// it again; and once the task closes both cards are back on the stack, asking.
    func testCardWaitsForWork() async throws {
        try await launchJoined()
        let fixture = try await home("card-waits-fixture")
        let title = try XCTUnwrap(fixture["title"] as? String)
        let other = try XCTUnwrap(fixture["other"] as? String)
        let choice = try XCTUnwrap(fixture["choice"] as? String)
        let ids = try XCTUnwrap(fixture["rows"] as? [String])
        let rows = ids.map { app.buttons["task-\($0)"] }
        let waiting = app.staticTexts["group-waiting"], queued = app.staticTexts["group-queued"]
        tab("Tasks")
        for row in rows {
            XCTAssertTrue(row.waitForPresence(timeout: 20), app.debugDescription)
            XCTAssertLessThan(waiting.frame.minY, row.frame.minY, "\(row.label) is under Waiting on you before the reply")
        }
        picture("0-tasks-before-the-reply")
        tab("Home")
        showCard(title)
        waitForShownBodyRevealed()

        let answered = try await home("card-waits-answer")
        let waits = try XCTUnwrap(answered["waits"] as? String)
        let line = try XCTUnwrap(answered["line"] as? String)
        let cue = app.buttons["thread-cue"]
        XCTAssertTrue(cue.waitForPresence(timeout: 20), app.debugDescription)
        let says = NSPredicate { _, _ in cue.exists && cue.value as? String == line }
        XCTAssertEqual(waitForPhonePredicate(says, object: nil, timeout: 20), .completed, app.debugDescription)
        XCTAssertTrue(cardHeading(title).exists, "The card being read was pulled away\n\(app.debugDescription)")
        XCTAssertTrue(app.buttons[choice].isEnabled, app.debugDescription)
        try await appearances("1-read-card-stays", showing: cue)
        reveal(cue); tapOnPhone(cue)
        let foot = app.staticTexts["thread-waiting"]
        XCTAssertTrue(foot.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(foot.label, line)
        // The card turns over to its thread, so the picture waits for the turn to end.
        waitForSteadyTarget(foot)
        picture("2-thread-says-what-it-waits-for")

        tab("Tasks")
        for row in rows {
            let named = NSPredicate { _, _ in row.exists && row.label.contains(waits) }
            XCTAssertEqual(waitForPhonePredicate(named, object: nil, timeout: 20), .completed, "\(waits)\n\(app.debugDescription)")
            XCTAssertLessThan(queued.frame.minY, row.frame.minY, "\(row.label) is under Queued while it waits")
        }
        XCTAssertFalse(waiting.exists, "Nothing is left under Waiting on you\n\(app.debugDescription)")
        try await appearances("3-tasks-while-they-wait", showing: rows[0])

        // Leaving Home moved on from the card, so it went; its row opens it again.
        tab("Home")
        XCTAssertTrue(cardHeading(title).waitForAbsence(timeout: 10), app.debugDescription)
        XCTAssertFalse(cardHeading(other).exists, app.debugDescription)
        tab("Tasks")
        tapOnPhone(rows[0])
        XCTAssertTrue(cardHeading(title).waitForPresence(timeout: 20), app.debugDescription)
        XCTAssertTrue(app.buttons[choice].waitForPresence(timeout: 10), app.debugDescription)
        // The card fades in with its body, so the picture waits for the body and its choices to hold still.
        waitForShownBodyRevealed()
        waitForSteadyTarget(app.buttons[choice])
        XCTAssertTrue(app.buttons[choice].isEnabled, app.debugDescription)
        picture("4-opened-from-its-row")

        _ = try await home("card-waits-end")
        let back = NSPredicate { _, _ in cue.exists && cue.value as? String != line }
        XCTAssertEqual(waitForPhonePredicate(back, object: nil, timeout: 20), .completed, app.debugDescription)
        showCard(other)
        tab("Tasks")
        for row in rows {
            let asks = NSPredicate { _, _ in waiting.exists && row.exists && waiting.frame.minY < row.frame.minY && !row.label.contains(waits) }
            XCTAssertEqual(waitForPhonePredicate(asks, object: nil, timeout: 20), .completed, app.debugDescription)
        }
        picture("5-tasks-once-the-work-ended")
    }
}
