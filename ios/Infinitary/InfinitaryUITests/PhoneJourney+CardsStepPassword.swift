import XCTest

/// The cards-step-password part (scripts/phone-test-plan.ts): its test and the steps only it takes.
extension PhoneJourney {
    /// INF-197's approved plan, part 2 (admin-password-iphone), the captain: "T3code has a feature that allows me to
    /// enter passwords securely for situations like this." Result: the masked field under an administrator step's
    /// command holds a typed password only until the press sends it, until the card is drawn again with a new one-time
    /// pass, and until the card is left. Data: the real home's administrator step on this computer and a stand-in sudo
    /// that accepts one invented password (tests/helpers/phoneHome.ts); only a wrong one is typed. Completion: after
    /// each of the three, the field reads as it did before anything was typed.
    func testStepPasswordFieldEmpties() async throws {
        try await launchJoined()
        let asked = try await home("step-password")
        let title = try XCTUnwrap(asked["title"] as? String)
        let wrong = try XCTUnwrap(asked["wrong"] as? String)
        showCard(title)
        waitForShownBodyRevealed()
        let field = app.secureTextFields["step-password"]
        XCTAssertTrue(field.waitForPresence(timeout: 10), app.debugDescription)
        // A secure field reads its placeholder while empty and bullets once it holds anything.
        let empty = field.value as? String
        func typeStepPassword(_ text: String) {
            let field = app.secureTextFields["step-password"]
            revealPhoneCardReading(field, in: app.scrollViews["card-scroll"], app: app)
            tapOnPhone(field)
            field.typeText(text)
            XCTAssertNotEqual(field.value as? String, empty, "The password was not typed\n\(app.debugDescription)")
        }
        // The home takes the card down while a command runs and raises it again, so the field is read once it is back.
        let emptied = NSPredicate { _, _ in
            let again = self.app.secureTextFields["step-password"]
            return again.exists && again.value as? String == empty
        }

        // Pressed: the wrong password goes, and the field is empty for the next try.
        typeStepPassword(wrong)
        let run = app.buttons["card-action-run-with-password"]
        reveal(run); tapOnPhone(run)
        // Both offers have the same title, so showCard can accept the old one. If the phone missed its departure,
        // only the new offer has the thread line about the refused run.
        let heading = cardHeading(title)
        let thread = app.buttons["thread-cue"]
        let changed = NSPredicate { _, _ in !heading.exists || thread.exists }
        XCTAssertEqual(waitForPhonePredicate(changed, object: nil, timeout: 20), .completed, app.debugDescription)
        showCard(title)
        XCTAssertTrue(thread.waitForPresence(timeout: 20), app.debugDescription)
        XCTAssertEqual(waitForPhonePredicate(emptied, object: nil, timeout: 20), .completed, "Run with password left the password in the field\n\(app.debugDescription)")

        // Drawn again with a new pass.
        XCTAssertTrue(field.waitForPresence(timeout: 10), app.debugDescription)
        typeStepPassword(wrong)
        _ = try await home("step-password-redraw")
        XCTAssertEqual(waitForPhonePredicate(emptied, object: nil, timeout: 20), .completed, "A card drawn again kept the password\n\(app.debugDescription)")

        // Left: the Tasks tab shown, then Home again.
        XCTAssertTrue(field.waitForPresence(timeout: 10), app.debugDescription)
        typeStepPassword(wrong)
        tapOnPhone(app.buttons["tab-tasks"])
        XCTAssertTrue(app.secureTextFields["step-password"].waitForAbsence(timeout: 10), app.debugDescription)
        tapOnPhone(app.buttons["tab-home"])
        waitForShownBodyRevealed()
        XCTAssertTrue(app.secureTextFields["step-password"].waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(waitForPhonePredicate(emptied, object: nil, timeout: 10), .completed, "Leaving the card kept the password\n\(app.debugDescription)")
    }
}
