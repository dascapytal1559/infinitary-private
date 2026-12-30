import XCTest

/// The advocate's steps of the cards-reads part (PhoneJourney+CardsReads.swift).
extension PhoneJourney {
    /// The advocate's mark (docs/card-authoring.md, "The advocate's mark"), asked for on the phone as on the Mac behind one
    /// switch in Settings that both share. Data: the test home's real core (tests/helpers/phoneAdvocateGuess.ts), a first
    /// mate's card with one question, and the marks file as the program that guesses writes it. Completion: Appearance
    /// shows the switch off; a guess written while it is off draws nothing; turned on by touch, the computer's saved
    /// switch is on and the guessed option and button carry the mark; a rewritten card loses it; the captain's own pick
    /// against the guess is all that is sent; the answered card still shows its mark; and turned off, it is gone.
    func advocateGuess() async throws {
        let fixture = try await home("advocate-card")
        let title = try XCTUnwrap(fixture["title"] as? String)
        XCTAssertTrue(cardHeading(title).waitForPresence(timeout: 10), app.debugDescription)
        waitForShownBodyRevealed()
        _ = try await home("advocate-guess")
        let marked = { [app] (words: String) in
            app.webViews.matching(identifier: "card-body").firstMatch.descendants(matching: .any)
                .matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch
        }
        let option = marked("Your advocate's guess, 86% sure")
        // The rewritten card's own guess, one it is not sure of, beside the older version's in the file.
        let unsure = marked("Your advocate's guess, 52%, not sure")
        let book = app.buttons["card-action-book"].firstMatch
        try await staysTrue(0.5, "A guess was drawn while the switch is off") { !option.exists }
        picture("advocate-card-off")

        try await turnAdvocateGuess(to: "1", from: "0")
        XCTAssertTrue(option.waitForPresence(timeout: 20), "The guessed option carries no mark\n\(app.debugDescription)")
        XCTAssertEqual(book.value as? String, "Your advocate's guess", "The guessed button reads out no mark")
        picture("advocate-card-on")

        _ = try await home("advocate-card-rewrite")
        XCTAssertTrue(option.waitForAbsence(timeout: 20), "A rewritten card kept the mark of the version before it")
        waitForShownBodyRevealed()
        XCTAssertEqual(book.value as? String ?? "", "", "The rewritten card's button kept the mark")
        _ = try await home("advocate-guess-unsure")
        XCTAssertTrue(unsure.waitForPresence(timeout: 20), "The new version's own guess drew no mark")
        picture("advocate-card-unsure")

        tapOnPhone(app.webViews.matching(identifier: "card-body").firstMatch.staticTexts["The pilot boat"].firstMatch)
        waitForAnsweredPhoneForm(in: app)
        tapOnPhone(book)
        XCTAssertTrue(cardHeading(title).waitForAbsence(timeout: 20), app.debugDescription)
        let sent = try await readPhoneUntil(20, read: {
            try await home("advocate-state", method: "GET")["sent"] as? String ?? ""
        }) { !$0.isEmpty }
        XCTAssertTrue(sent.contains("The pilot boat"), "The captain's pick did not reach the computer: \(sent)")
        XCTAssertFalse(sent.contains("dvocate") || sent.contains("52%"), "The guess went with the answer: \(sent)")

        _ = try await home("advocate-past")
        XCTAssertTrue(cardHeading(title).waitForPresence(timeout: 20), app.debugDescription)
        XCTAssertTrue(unsure.waitForPresence(timeout: 20), "The answered card lost its mark\n\(app.debugDescription)")
        picture("advocate-card-past")
        try await turnAdvocateGuess(to: "0", from: "1")
        // Opening Settings let the past card go, so it is shown again: only the switch can keep its marks away now.
        _ = try await home("advocate-past")
        XCTAssertTrue(cardHeading(title).waitForPresence(timeout: 20), app.debugDescription)
        waitForShownBodyRevealed()
        try await staysTrue(1, "Turned off, a mark stayed on the answered card") {
            !unsure.exists && !(book.value as? String ?? "").contains("advocate")
        }
        picture("advocate-card-past-off")
    }

    /// Turns the switch in Settings → Appearance and checks the computer saved it.
    private func turnAdvocateGuess(to value: String, from current: String) async throws {
        openSettingsList()
        showThisPhoneSide()
        let appearance = app.buttons["phone-settings-appearance"]
        XCTAssertTrue(appearance.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(appearance)
        let toggle = app.switches["phone-advocate-guess"].firstMatch
        XCTAssertTrue(toggle.waitForPresence(timeout: 10), app.debugDescription)
        revealForProbe(toggle, in: settingsCard)
        XCTAssertEqual(toggle.value as? String, current, "The switch is not as the computer holds it")
        tapOnPhone(toggle)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "value == %@", value), object: toggle, timeout: 10),
                       .completed, "The switch did not turn")
        picture("advocate-settings-\(value == "1" ? "on" : "off")")
        // The switch shows what was asked for before the computer has saved it.
        let saved = try await readPhoneUntil(20, read: {
            try await home("advocate-state", method: "GET")["on"] as? Bool
        }) { $0 == (value == "1") }
        XCTAssertEqual(saved, value == "1", "The computer did not save the switch")
        closeComputerDetails()
    }
}
