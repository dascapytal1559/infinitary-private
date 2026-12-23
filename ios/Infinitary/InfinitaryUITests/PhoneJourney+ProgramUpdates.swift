import XCTest

/// The talk-drafts part's steps on the programs the crew runs (scripts/phone-test-plan.ts).
extension PhoneJourney {
    /// INF-623 (docs/ios.md, "Updating the programs the crew runs"): the captain asked that "if any of the provider
    /// models or harnesses updated ... we get an update notice and we can click update directly". The test home offers
    /// Claude Code and Antigravity CLI one release behind on its own computer and on Build Mac, whose agy updater fails,
    /// and Old Mac runs an Infinitary too old to be asked (tests/helpers/phoneProgramUpdates.ts). A phone opening on
    /// that home counts the updates under the message box with no visit to Settings, the computer's row reads the list
    /// when it opens, its Update opens "Update 2 computers?", whose Update asks both computers, shows the programs
    /// updating and then each result, and the line under the message box counts what is left.
    func programUpdatesChecks() async throws {
        app.terminate()
        _ = try await home("program-updates", body: "offered")
        try await launchPhoneApp(app)
        reach("Live")
        let line = app.staticTexts["program-updates-line"]
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "label == %@", "4 program updates available"), object: line, timeout: 20),
                       .completed, app.debugDescription)
        picture("program-updates-line-offered")
        computerDetails(repeatDiscarded: false)
        let status = app.staticTexts["program-updates-status"]
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "label == %@", "4 program updates"), object: status, timeout: 20),
                       .completed, app.debugDescription)
        for _ in 0..<6 where !status.isHittable { app.swipeUp() }
        picture("program-updates-row")
        let open = app.buttons["program-updates-open"].firstMatch
        XCTAssertTrue(open.waitForPresence(timeout: 10), app.debugDescription)
        waitForSteadyTarget(open)
        tapOnPhone(open, repeatDiscarded: false)
        let title = app.staticTexts["program-updates-title"]
        XCTAssertTrue(title.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(title.label, "Update 2 computers?")
        for line in ["Claude Code 2.1.351 → 2.1.355", "Antigravity CLI 1.6.1 → 1.6.2"] {
            let rows = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", line))
            XCTAssertEqual(rows.count, 2, "\(line) on Test Mac mini and on Build Mac: \(app.debugDescription)")
        }
        XCTAssertTrue(app.staticTexts["Update Infinitary there first"].exists, app.debugDescription)
        XCTAssertFalse(app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "Codex CLI")).firstMatch.exists,
                       "A current program is left out of the list")
        picture("program-updates-sheet")
        let update = app.buttons["program-updates-update"]
        waitForSteadyTarget(update)
        tapOnPhone(update, repeatDiscarded: false)
        // The test home's next status read settles the updates, which the sheet reads every second while they run.
        let failed = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "Its updater did not finish")).firstMatch
        XCTAssertTrue(failed.waitForPresence(timeout: 20), app.debugDescription)
        XCTAssertTrue(failed.label.contains("error: download returned HTTP 503"), failed.label)
        let updated = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "Updated to 2.1.355"))
        XCTAssertEqual(updated.count, 2, app.debugDescription)
        XCTAssertEqual(app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "Updated to 1.6.2")).count, 1,
                       app.debugDescription)
        picture("program-updates-sheet-updated")
        let asked = try await home("program-updates-state", method: "GET")
        let requests = try XCTUnwrap(asked["asks"] as? [[String: Any]], "\(asked)")
        XCTAssertEqual(requests.count, 1, "\(asked)")
        let computers = try XCTUnwrap(requests.first?["computers"] as? [[String: Any]], "\(asked)")
        XCTAssertEqual(computers.map { $0["deviceId"] as? String ?? "home" }, ["home", "device-build-mac"],
                       "Update asks both computers with an update offered, and not the one too old to ask")
        let notNow = app.buttons["program-updates-not-now"]
        tapOnPhone(notNow, repeatDiscarded: false)
        XCTAssertTrue(title.waitForAbsence(timeout: 10), app.debugDescription)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "label == %@", "1 program update"), object: status, timeout: 20),
                       .completed, app.debugDescription)
        closeComputerDetails(repeatDiscarded: false)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "label == %@", "1 program update available"), object: line, timeout: 20),
                       .completed, app.debugDescription)
        verifyPhoneComposerBounds(app: app)
        picture("program-updates-line")
        // Back to a computer with no program installed: the row says so, and the line under the message box leaves.
        _ = try await home("program-updates", body: "")
        computerDetails(repeatDiscarded: false)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "label == %@",
                                                         "No computer has Claude Code, Antigravity CLI or Codex CLI installed."),
                                             object: status, timeout: 20), .completed, app.debugDescription)
        closeComputerDetails(repeatDiscarded: false)
        XCTAssertTrue(line.waitForAbsence(timeout: 20), app.debugDescription)
    }
}
