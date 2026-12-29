import XCTest

/// The cards-revise part's steps for a card's thread opened from its bar (scripts/phone-test-plan.ts).
extension PhoneJourney {
    /// The captain: "put chat thread as an icon in the top row. Remove the flagging icon. Make the thread icon show a blue
    /// dot if there is a new message in the chat", then "always show the icon so I can start a chat without scrolling down",
    /// with the dot cleared on every device once one of them read the thread (docs/card-threads.md, "Read on every device").
    /// Data: the long crewmate card of the cards-top-bar part, whose thread holds the captain's question and one message
    /// for the revision and its answer, beside a first mate card with no thread. The icon's value says what the dot shows,
    /// how many messages are new.
    /// Completion: the icon stands before the minus and neither side offers Report; a reply that came while the app was
    /// closed counts as new after a fresh start; opening the thread clears it, on the computer too, and a restart keeps it
    /// cleared; a thread read on the computer clears it here; the captain's own line never counts; the card with no thread
    /// opens it with the keyboard up; and at the largest text size the bar's controls still stand apart inside the screen.
    /// Starts with the phone joined, on whatever card shows; it leaves the app at the largest text size.
    func threadIconAndDot() async throws {
        let fixture = try await home("top-bar-card")
        let title = try XCTUnwrap(fixture["title"] as? String)
        let shortTitle = try XCTUnwrap(fixture["shortTitle"] as? String)
        try await showCardAgain(title)
        let icon = app.buttons["card-thread"]
        XCTAssertTrue(icon.waitForPresence(timeout: 10), app.debugDescription)
        threadIconReads("1 new")
        XCTAssertFalse(app.buttons["Report this card"].exists, "The card's front still offers Report")
        XCTAssertEqual(barFitProblems(), [])
        try await appearances("thread-icon-new", showing: icon)

        // A reply that comes while the app is closed.
        app.terminate()
        let words = "Both fixes fit in one morning if the launch leaves by eight."
        try await threadLine("crewmate", words)
        try await launchPhoneApp(app)
        try await showCardAgain(title)
        threadIconReads("2 new")
        XCTAssertEqual(app.buttons["thread-cue"].value as? String, "2 new", "The foot's latest line and the icon share one count")

        tapOnPhone(icon)
        let back = app.descendants(matching: .any).matching(identifier: "card-back").firstMatch
        XCTAssertTrue(back.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(back.staticTexts[words].waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertFalse(app.buttons["Report this card"].exists, "The thread's head still offers Report")
        picture("thread-open")
        // The computer hears it: its mark reaches the thread's newest line, which is what clears its other devices.
        var state: [String: Any] = [:]
        let deadline = Date(timeIntervalSinceNow: 10)
        repeat { state = try await home("top-bar-thread", method: "GET") } while state["read"] as? Int != state["newest"] as? Int && Date() < deadline
        XCTAssertEqual(state["read"] as? Int, try XCTUnwrap(state["newest"] as? Int), "Opening the thread did not reach the computer")
        tapOnPhone(app.buttons["thread-return"])
        XCTAssertTrue(back.waitForAbsence(timeout: 10), app.debugDescription)
        threadIconReads("3 messages")
        try await appearances("thread-icon-read", showing: icon)

        app.terminate(); try await launchPhoneApp(app)
        try await showCardAgain(title)
        threadIconReads("3 messages")

        // Read on the computer, a new line stops being new here with no press.
        try await threadLine("crewmate", "The harbour office agreed to eight.")
        threadIconReads("1 new")
        _ = try await home("top-bar-thread-read")
        threadIconReads("4 messages")
        try await threadLine("captain", "Good, book the launch.")
        threadIconReads("5 messages")

        // No thread yet: one press starts it.
        showCard(shortTitle)
        waitForShownBodyRevealed()
        XCTAssertTrue(icon.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(icon.value as? String ?? "", "", "A card with no thread counts no message")
        tapOnPhone(icon)
        XCTAssertTrue(back.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(app.keyboards.firstMatch.waitForPresence(timeout: 10), "The empty thread opened with no cursor in its message box")
        XCTAssertNotNil(waitForSteadyTarget(app.buttons["thread-return"]), app.debugDescription)
        picture("thread-empty-open")

        app.terminate()
        app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
        try await launchPhoneApp(app)
        try await showCardAgain(title)
        picture("thread-icon-largest-text")
        XCTAssertEqual(barFitProblems(), [])
    }

    /// What is wrong with the shown card's bar: its controls stand left to right, apart, whole on the screen, and each is
    /// at least the 44 points a finger needs.
    func barFitProblems() -> [String] {
        var problems: [String] = []
        var edge = app.frame.minX
        for name in ["card-link-input", "card-menu", "card-thread", "card-size", "put-aside-card"] {
            let button = app.buttons[name]
            guard button.exists else {
                if ["card-thread", "put-aside-card"].contains(name) { problems.append("\(name) is missing") }
                continue
            }
            let frame = button.frame
            if frame.minX < edge - 0.5 { problems.append("\(name) starts at \(frame.minX), inside what stands before it, which ends at \(edge)") }
            if frame.maxX > app.frame.maxX { problems.append("\(name) ends at \(frame.maxX), past the screen") }
            if name != "card-link-input", frame.width < 43.5 || frame.height < 43.5 { problems.append("\(name) is \(frame.size)") }
            edge = frame.maxX
        }
        return problems
    }

    private func threadIconReads(_ words: String) {
        let icon = app.buttons["card-thread"]
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in icon.exists && icon.value as? String == words }, object: nil, timeout: 20),
                       .completed, "The icon never read \(words)\n\(app.debugDescription)")
    }

    /// The card again after a fresh start or new cards, whose first card may be its neighbour.
    private func showCardAgain(_ title: String) async throws {
        XCTAssertTrue(app.staticTexts["card-title"].waitForPresence(timeout: 30), app.debugDescription)
        showCard(title)
        waitForShownBodyRevealed()
    }

    private func threadLine(_ who: String, _ text: String) async throws {
        let body = try JSONSerialization.data(withJSONObject: ["who": who, "text": text])
        _ = try await home("top-bar-thread-line", body: String(decoding: body, as: UTF8.self))
    }
}
