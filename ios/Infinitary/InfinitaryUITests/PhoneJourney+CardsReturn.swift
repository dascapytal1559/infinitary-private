import XCTest

/// A step of the cards-revise part (scripts/phone-test-plan.ts), on the cards its own home offers.
extension PhoneJourney {
    /// INF-1560, the captain: "for each card to remember which view i was on last: card or thread. when that card comes
    /// back, i want it to be the same view. so a conversation i was having with crew can return directly".
    /// Data: a first mate card put aside from its thread, which holds `line`; then two cards, whose first mate one has no
    /// thread until the captain's reply, which the stand-in first mate answers once the journey asks it to.
    /// Completion: the put-aside card comes back from Tasks on its thread, and again after iOS closed the app, where Card
    /// marks a revision that came meanwhile; put aside from its face it comes back on its face; a card replied to and put
    /// aside comes back on its thread once the answer brings it, while the card never opened stands on its face.
    func returnsOnItsSide(_ title: String, reading line: String, offer: String?) async throws {
        let back = app.descendants(matching: .any).matching(identifier: "card-back").firstMatch
        let cardButton = app.buttons["thread-return"]
        bringBackFromTasks(title)
        XCTAssertTrue(app.buttons["put-aside-card"].waitForPresence(timeout: 10) || back.exists, app.debugDescription)
        XCTAssertTrue(back.exists, "A card put aside from its thread came back on its face\n\(app.debugDescription)")
        choicesWork(on: back)
        picture("7-brought-back")
        XCTAssertTrue(back.staticTexts[line].waitForPresence(timeout: 10), app.debugDescription)

        app.terminate()
        let revised = try await home("flip-card-revise", body: #"{"added":"Its longest check ends in ten minutes."}"#)
        XCTAssertNotEqual(offer, revised["offerId"] as? String, "The revision kept its offer")
        try await launchPhoneApp(app)
        XCTAssertTrue(threadHeading(title).waitForPresence(timeout: 30),
                      "A card left on its thread opened on its face after the app closed\n\(app.debugDescription)")
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "value == 'updated'"), object: cardButton, timeout: 10), .completed,
                       "Card carries no mark for the revision that came while the app was closed")
        choicesWork(on: back)
        picture("8-thread-after-relaunch")

        tapOnPhone(cardButton)
        XCTAssertTrue(back.waitForAbsence(timeout: 10), app.debugDescription)
        waitForShownBodyRevealed()
        tapOnPhone(app.buttons["put-aside-card"])
        XCTAssertTrue(cardHeading(title).waitForAbsence(timeout: 10), app.debugDescription)
        bringBackFromTasks(title)
        XCTAssertTrue(cardHeading(title).waitForPresence(timeout: 10), app.debugDescription)
        waitForShownBodyRevealed()
        XCTAssertFalse(back.exists, "A card put aside from its face came back on its thread\n\(app.debugDescription)")

        let two = try await home("top-bar-card")
        let long = try XCTUnwrap(two["title"] as? String)
        let short = try XCTUnwrap(two["shortTitle"] as? String)
        let ask = try XCTUnwrap(two["shortAsk"] as? String)
        XCTAssertTrue(cardHeading(title).waitForAbsence(timeout: 10), app.debugDescription)
        showCard(short)
        waitForShownBodyRevealed()
        let reply = app.descendants(matching: .any).matching(identifier: "card-reply").firstMatch
        focusForPhoneTyping(reply, in: app)
        reply.typeText(ask)
        tapOnPhone(app.buttons["send-reply"])
        XCTAssertTrue(back.staticTexts[ask].waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(app.buttons["thread-put-aside"])
        XCTAssertTrue(cardHeading(long).waitForPresence(timeout: 10), "The card put aside stayed on Home\n\(app.debugDescription)")
        XCTAssertFalse(back.exists, "A card never opened came up on its thread\n\(app.debugDescription)")
        _ = try await readPhoneUntil(45, interval: 1, read: { try await self.home("top-bar-short-held", method: "GET")["held"] as? Int }, until: { $0 == 1 })
        let answered = try await home("top-bar-short-answer")
        let answer = try XCTUnwrap(answered["answer"] as? String)
        // The answer brings the card back to the row, where the pager lists it.
        let pager = app.descendants(matching: .any).matching(identifier: "card-pager").firstMatch
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "label ENDSWITH 'of 2'"), object: pager, timeout: 20), .completed,
                       "The answer did not bring its card back\n\(app.debugDescription)")
        tapOnPhone(pager)
        let item = app.buttons[short].firstMatch
        XCTAssertTrue(item.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(item)
        XCTAssertTrue(threadHeading(short).waitForPresence(timeout: 10),
                      "The answered card came back on its face\n\(app.debugDescription)")
        XCTAssertTrue(back.staticTexts[answer].waitForPresence(timeout: 10), app.debugDescription)
        choicesWork(on: back)
        picture("9-answered-on-its-thread")
    }

    /// A card's choices wait for its body to draw, which a card that opens on its thread does behind it.
    private func choicesWork(on back: XCUIElement) {
        let choice = back.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'card-action-'")).firstMatch
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "enabled == true"), object: choice, timeout: 20), .completed,
                       "The choices of a card on its thread never took a press\n\(app.debugDescription)")
    }

    private func threadHeading(_ title: String) -> XCUIElement {
        app.staticTexts.matching(identifier: "thread-title").matching(NSPredicate(format: "label == %@", title)).firstMatch
    }

    private func bringBackFromTasks(_ title: String) {
        tab("Tasks")
        let row = app.buttons.matching(identifier: "minimized-card").matching(NSPredicate(format: "label == %@", title)).firstMatch
        XCTAssertTrue(row.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(row)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "selected == true"), object: app.buttons["tab-home"], timeout: 10),
                       .completed, "Its row did not turn to Home")
    }
}
