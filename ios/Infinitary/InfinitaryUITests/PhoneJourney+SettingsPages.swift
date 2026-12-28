import XCTest

/// The settings-pages part (scripts/phone-test-plan.ts): its test and the steps only it takes.
extension PhoneJourney {
    /// INF-3563, the approved plan and the captain's choices on it: the phone's Settings shows the computer's
    /// Intelligence (the allowance only), Automation (Pause, Resume, Pause all, and a draft turned on after the
    /// computer's review), Usage (read only), Projects and Runbooks, in the computer's own words, and signing in stays
    /// on the computer. INF-190's approved plan adds Features: the computer's build's FORK.md, superseded rows last,
    /// with the computer's stars (INF-589's design pass, row 39). INF-489's approved plan adds Programs, read only: what
    /// there is to look at, then each computer's programs, one program's page, Find, Refresh, a read that fails and the
    /// computer out of reach. Its final rows bring Runbooks, Automation and Features to the same list: Find with its
    /// count, groups with counts, and one page per entry, which keeps the entry's switch, action or star.
    /// INF-17153's approved plan adds Community: the runbooks and panels people share, whose Add raises the computer's
    /// consent card here, and the project's own pages, which need no computer.
    /// Data: this part's computer starts with four accounts, the allowance readings of three, two projects, a few weeks
    /// of recorded usage, four automations and an installed programs list (tests/helpers/phoneSettings.ts), each written
    /// by the app's own writers, and reads a public list of two runbooks, one of them added, and two panels from its own
    /// loopback address.
    /// Completion: each page shows what the computer holds; each change asked here is the computer's own afterwards
    /// (`settings-state`); a new allowance reading reaches the open page; the arrows, Return and Command-[ reach and
    /// leave every page. Escape leaves a page too, but XCTest's typist sends the simulator no key event for it, so
    /// no step here presses it.
    /// INF-330's part phone-card (the captain: "this might seek to put the entire settings on a card so everything can
    /// remain as where they are and we can still have the input box over the settings"): Settings is one card on Home
    /// with the message box under it, a page's field lifts the card while the box steps aside, the minus and
    /// Shift-Command-M take it off Home with its page and scroll kept, and on an iPad on its side it sits beside the
    /// sidebar with Maximize card.
    /// Resources: this part's own simulator and test home; no account, sign-in or signing material.
    func testSettingsPages() async throws {
        try await launchFresh()
        try await join()
        let start = try await home("settings-state", method: "GET")
        let rules = try XCTUnwrap(start["rules"] as? [String: [String: Any]])
        let morning = try XCTUnwrap(rules["morning"]?["id"] as? String), weekly = try XCTUnwrap(rules["weekly"]?["id"] as? String)
        let draft = try XCTUnwrap(rules["draft"]?["id"] as? String), once = try XCTUnwrap(rules["once"]?["id"] as? String)
        let books = try XCTUnwrap(start["runbooks"] as? [String: Bool])

        // The list: the computer's sections under First mate, after the computer's own row (INF-14041), each row saying
        // its state in the computer's words. The captain's order: "intelligence > usage > projects, run books, etc.",
        // then Integrations, which starts the desktop's next group, and Community.
        openSettingsList(repeatDiscarded: false)
        let rows = ["computer", "intelligence", "usage", "projects", "runbooks", "automation", "programs", "features", "integrations", "community"]
            .map(settingsRow)
        for row in rows { XCTAssertTrue(row.waitForPresence(timeout: 20), "\(row)\n\(app.debugDescription)") }
        for (above, below) in zip(rows, rows.dropFirst()) { XCTAssertLessThan(above.frame.maxY, below.frame.minY + 1, "\(above) sits above \(below)") }
        let on = books.values.filter { $0 }.count
        settingsShows(settingsRow("projects"), "2 projects")
        settingsShows(settingsRow("intelligence"), "4 accounts · 1 needs a sign-in")
        settingsShows(settingsRow("usage"), "19.00M tokens · Last 30 days")
        settingsShows(settingsRow("runbooks"), "\(on) on · \(books.count - on) off")
        settingsShows(settingsRow("automation"), "1 active · 1 paused")
        settingsShows(settingsRow("programs"), "Not read yet")
        settingsShows(settingsRow("features"), "What this fork adds")
        try await appearances("settings-pages", showing: settingsRow("intelligence"))
        try await settingsCardWithBox()

        try await settingsIntelligence(from: settingsRow("intelligence"))
        // Command-Comma on a page moves the card to its list in place (docs/ios.md). A card put up afresh would start its
        // ring on Your computer, so the step below reaching Automation proves the card was kept.
        waitForSteadyTarget(app.buttons["phone-settings-back"])
        try await pressPhoneKey(",", modifiers: .command, in: app)
        XCTAssertTrue(app.buttons["phone-settings-back"].waitForAbsence(timeout: 10), app.debugDescription)
        XCTAssertTrue(settingsRow("computer").waitForPresence(timeout: 10), app.debugDescription)

        // The ring rests where the last page opened, on Intelligence: four rows down, past Usage, Projects and
        // Runbooks, is Automation.
        waitForSteadyTarget(settingsRow("automation"))
        for _ in 0..<4 { app.typeKey(XCUIKeyboardKey.downArrow.rawValue, modifierFlags: []) }
        try await appearances("settings-registries", showing: settingsRow("automation"))
        app.typeKey("\n", modifierFlags: [])
        try await settingsAutomation(morning: morning, weekly: weekly, draft: draft, once: once)
        try await settingsBackToList()

        waitForSteadyTarget(settingsRow("programs"))
        tapOnPhone(settingsRow("programs"), repeatDiscarded: false)
        try await settingsPrograms()
        try await settingsBackToList()
        settingsShows(settingsRow("programs"), "16 · 2 to look at")

        waitForSteadyTarget(settingsRow("features"))
        tapOnPhone(settingsRow("features"), repeatDiscarded: false)
        try await settingsFeatures()
        try await settingsBackToList()

        tapOnPhone(settingsRow("usage"), repeatDiscarded: false)
        try await settingsUsage()
        try await settingsBackToList()

        waitForSteadyTarget(settingsRow("projects"))
        tapOnPhone(settingsRow("projects"), repeatDiscarded: false)
        try await settingsProjects()
        try await settingsBackToList()

        waitForSteadyTarget(settingsRow("runbooks"))
        tapOnPhone(settingsRow("runbooks"), repeatDiscarded: false)
        try await settingsRunbooks()
        try await settingsHideAndReturn()
        try await settingsBesideSidebar()
        tapOnPhone(app.buttons["close-phone-settings"])
        XCTAssertTrue(app.buttons["close-phone-settings"].waitForAbsence(timeout: 10))

        openSettingsList(repeatDiscarded: false)
        let community = settingsRow("community")
        settingsShows(community, "Runbooks and panels people share")
        waitForSteadyTarget(community)
        tapOnPhone(community, repeatDiscarded: false)
        try await settingsCommunity()
    }

    private func settingsCommunity() async throws {
        let recap = settingsPart("community-item-evening-recap"), clock = settingsPart("community-item-tokyo-clock")
        let addRecap = app.buttons["community-add-evening-recap"], addLost = app.buttons["community-add-lost-clock"]
        XCTAssertTrue(recap.waitForPresence(timeout: 20), app.debugDescription)
        for words in ["Evening recap", "by ana-r · v1.0.0", "Gathers what each task did today into one evening note."] { settingsShows(recap, words) }
        XCTAssertEqual(addRecap.label, "Add Evening recap", "VoiceOver names what Add adds")
        XCTAssertLessThan(recap.frame.minY, clock.frame.minY, "Runbooks come before panels")
        try await appearances("settings-community", showing: recap)

        let field = app.textFields["community-find"]
        tapOnPhone(field, repeatDiscarded: false)
        field.typeText("tokyo clock")
        XCTAssertTrue(recap.waitForAbsence(timeout: 10), "The search leaves out what holds none of its words\n\(app.debugDescription)")
        XCTAssertTrue(clock.exists, app.debugDescription)
        field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: "tokyo clock".count) + "abacus")
        settingsShows(settingsPart("community-none"), "Nothing shared matches “abacus”.")
        picture("settings-community-none")
        field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: "abacus".count) + "\n")
        XCTAssertTrue(recap.waitForPresence(timeout: 10), app.debugDescription)

        // An add the computer refuses says why on its row, and no card goes up.
        settingsScroll(to: addLost)
        waitUntilEnabled(addLost)
        tapOnPhone(addLost, repeatDiscarded: false)
        settingsShows(settingsPart("community-error-lost-clock"), "Its files could not be fetched. Try again later.")
        try await settingsKeeps("shared.asks", "0")

        // Out of reach the rows stay, nothing can be added, and the project's own pages still open.
        _ = try await home("offline")
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in !addRecap.isEnabled }, object: nil, timeout: 40), .completed, app.debugDescription)
        settingsShows(settingsPart("community-notice"), "Test Mac mini is out of reach, so nothing can be added now.")
        waitForSteadyTarget(addRecap)
        picture("settings-community-away")
        for link in ["github", "discord", "x"] { XCTAssertTrue(app.buttons["community-\(link)"].isEnabled, "\(link) opens without the computer") }
        _ = try await home("online")
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in addRecap.isEnabled }, object: nil, timeout: 40), .completed, app.debugDescription)

        // Add closes Settings on the computer's own consent card, whose Add it adds the runbook there.
        for _ in 0..<6 where !(addRecap.exists && addRecap.isHittable) { app.swipeDown(velocity: .slow) }
        waitForSteadyTarget(addRecap)
        tapOnPhone(addRecap, repeatDiscarded: false)
        XCTAssertTrue(cardHeading("Add Evening recap?").waitForPresence(timeout: 30), app.debugDescription)
        XCTAssertTrue(app.buttons["close-phone-settings"].waitForAbsence(timeout: 10), "Settings makes way for the card")
        waitForShownBodyRevealed()
        picture("settings-community-card")
        try await settingsKeeps("shared.asks", "1")
        try await settingsKeeps("shared.added.evening-recap", "false")
        let add = app.buttons["card-action-add"]
        reveal(add)
        tapOnPhone(add, repeatDiscarded: false)
        XCTAssertTrue(cardHeading("Add Evening recap?").waitForAbsence(timeout: 30), app.debugDescription)
        try await settingsHolds("shared.added.evening-recap", "true")
    }

    /// The card stands at the front of Home with the message box under it, and typing in the box keeps both in view,
    /// the card shrinking to the room above the box and the keyboard.
    private func settingsCardWithBox() async throws {
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "selected == true"), object: app.buttons["tab-home"], timeout: 10),
                       .completed, "Settings opens on Home")
        let card = settingsCard
        XCTAssertTrue(card.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(app.otherElements.matching(identifier: "phone-settings-card").count, 1, "One Settings card")
        let box = keyboardInput("message-box")
        XCTAssertTrue(box.waitForPresence(timeout: 10) && box.isHittable, "The message box stays usable under Settings: \(app.debugDescription)")
        XCTAssertGreaterThanOrEqual(box.frame.minY, card.frame.maxY - 1, "The message box sits under the card")
        waitForSteadyTarget(card)
        picture("settings-card")

        focusForPhoneTyping(box, in: app)
        box.typeText("Which runbooks are on?")
        let keyboard = app.keyboards.firstMatch
        XCTAssertTrue(keyboard.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "value == %@", "Which runbooks are on?"), object: box, timeout: 10),
                       .completed, "\(String(describing: box.value))")
        let above = NSPredicate { _, _ in card.exists && card.frame.maxY <= box.frame.minY + 1 && box.frame.maxY <= keyboard.frame.minY + 1 }
        XCTAssertEqual(waitForPhonePredicate(above, object: nil, timeout: 10), .completed,
                       "The card shrinks above the box and the keyboard: card \(card.frame) box \(box.frame) keyboard \(keyboard.frame)")
        XCTAssertTrue(settingsRow("intelligence").exists, "The card still shows Settings while the box types")
        waitForSteadyTarget(card)
        picture("settings-card-box-keyboard")
        box.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 22))
        try await dismissKeyboardForProbe()
    }

    /// INF-334's review of INF-330's part phone-card: a page's keyboard owner steps aside for the message box under the
    /// card, as the list's does, so the box keeps its keyboard and its words while a page shows, and the Space it types
    /// presses nothing on the page.
    private func typeInBoxOverPage(showing control: XCUIElement) async throws {
        let card = settingsCard, box = keyboardInput("message-box"), words = "Is review on for the website?"
        let was = control.value as? String
        focusForPhoneTyping(box, in: app)
        box.typeText(words)
        let keyboard = app.keyboards.firstMatch
        XCTAssertTrue(keyboard.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "value == %@", words), object: box, timeout: 10),
                       .completed, "The box keeps its words while a page shows: \(String(describing: box.value))")
        let above = NSPredicate { _, _ in card.exists && card.frame.maxY <= box.frame.minY + 1 && box.frame.maxY <= keyboard.frame.minY + 1 }
        XCTAssertEqual(waitForPhonePredicate(above, object: nil, timeout: 10), .completed,
                       "The card shrinks above the box and the keyboard: card \(card.frame) box \(box.frame) keyboard \(keyboard.frame)")
        XCTAssertEqual(control.value as? String, was, "Typing in the box presses nothing on the page")
        XCTAssertTrue(control.exists, "Typing in the box opens nothing on the page: \(app.debugDescription)")
        waitForSteadyTarget(card)
        picture("settings-page-box-keyboard")
        box.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: words.count))
        try await dismissKeyboardForProbe()
    }

    /// The minus and Shift-Command-M take the card off Home; the gear brings it back on the page it showed, scrolled as
    /// it was, and the gear pressed with the card in front goes to the list.
    private func settingsHideAndReturn() async throws {
        let card = settingsCard, close = app.buttons["close-phone-settings"]
        let offered = app.buttons["runbook-row-review@phone-website"]
        XCTAssertTrue(offered.waitForPresence(timeout: 10), "Runbooks is still open, scrolled to its projects' runbooks: \(app.debugDescription)")
        try await typeInBoxOverPage(showing: offered)
        waitForSteadyTarget(offered)
        let place = offered.frame.minY
        picture("settings-scrolled-before-minus")

        tapOnPhone(close, repeatDiscarded: false)
        XCTAssertTrue(card.waitForAbsence(timeout: 10), "The minus takes Settings off Home: \(app.debugDescription)")
        XCTAssertTrue(keyboardInput("message-box").waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(settingsButton, repeatDiscarded: false)
        XCTAssertTrue(card.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(offered.waitForPresence(timeout: 10), "The gear brings back the page it showed: \(app.debugDescription)")
        waitForSteadyTarget(offered)
        XCTAssertEqual(offered.frame.minY, place, accuracy: 2, "The page comes back scrolled as it was")
        picture("settings-scrolled-after-gear")

        try await pressPhoneKey("m", modifiers: [.command, .shift], in: app)
        XCTAssertTrue(card.waitForAbsence(timeout: 10), "Shift-Command-M takes Settings off Home: \(app.debugDescription)")
        tapOnPhone(settingsButton, repeatDiscarded: false)
        XCTAssertTrue(offered.waitForPresence(timeout: 10), "The gear brings back the page again: \(app.debugDescription)")

        waitForSteadyTarget(settingsButton)
        tapOnPhone(settingsButton, repeatDiscarded: false)
        XCTAssertTrue(app.buttons["phone-settings-back"].waitForAbsence(timeout: 10), "The gear on the card in front goes to the list")
        XCTAssertTrue(settingsRow("runbooks").waitForPresence(timeout: 10), app.debugDescription)
    }

    /// On an iPad on its side the card sits on the stage beside the sidebar, and Maximize card gives it Home's room.
    private func settingsBesideSidebar() async throws {
        guard phoneTurnedLayout(app) == .wide else { return }
        XCUIDevice.shared.orientation = .landscapeLeft
        defer { XCUIDevice.shared.orientation = .portrait }
        let sidebar = app.otherElements["phone-sidebar"], card = settingsCard
        XCTAssertTrue(sidebar.waitForPresence(timeout: 20), app.debugDescription)
        let size = card.buttons["card-size"]
        XCTAssertTrue(size.waitForPresence(timeout: 20), "Maximize card shows beside the sidebar: \(app.debugDescription)")
        waitForSteadyTarget(card)
        let beside = card.frame
        XCTAssertGreaterThanOrEqual(beside.minX, sidebar.frame.maxX - 1, "The card sits beside the sidebar")
        // In light and dark, as the release note's picture pair shows it.
        try await appearances("settings-card-ipad-wide", showing: card.staticTexts["phone-settings-title"])
        tapOnPhone(size, repeatDiscarded: false)
        let grown = NSPredicate { _, _ in card.frame.height > beside.height + 20 }
        XCTAssertEqual(waitForPhonePredicate(grown, object: nil, timeout: 10), .completed, "Maximize card gives it Home's room: \(card.frame)")
        picture("settings-card-ipad-maximized")
        tapOnPhone(size, repeatDiscarded: false)
        let restored = NSPredicate { _, _ in abs(card.frame.height - beside.height) < 2 }
        XCTAssertEqual(waitForPhonePredicate(restored, object: nil, timeout: 10), .completed, "Restore card gives the room back: \(card.frame)")
    }

    private func settingsRow(_ id: String) -> XCUIElement { app.buttons["phone-settings-\(id)"] }

    private func settingsIntelligence(from row: XCUIElement) async throws {
        tapOnPhone(row, repeatDiscarded: false)
        let summary = app.staticTexts["intelligence-summary"]
        XCTAssertTrue(summary.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(summary.label, "4 accounts · 1 needs a sign-in")
        let accounts = ["personal", "work", "team", "metered"].map { settingsPart("intelligence-account-acct_phone_\($0)") }
        for account in accounts { XCTAssertTrue(account.waitForPresence(timeout: 10), "\(account)\n\(app.debugDescription)") }
        for (above, below) in zip(accounts, accounts.dropFirst()) { XCTAssertLessThan(above.frame.minY, below.frame.minY, "The computer's order") }
        settingsShows(accounts[0], "Personal")
        settingsShows(accounts[0], "Plus · ada@example.com")
        let session = settingsPart("intelligence-meter-session")
        XCTAssertTrue(session.label.hasPrefix("session, 74%"), session.label)
        XCTAssertTrue(settingsPart("intelligence-meter-weekly").label.hasPrefix("weekly, 62%"))
        // The ask: each account's score in place of "on pace", which an account inside both its windows no longer says.
        let score = settingsPart("intelligence-score-acct_phone_personal")
        XCTAssertTrue(score.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(score.label.hasPrefix("Score "), score.label)
        XCTAssertFalse(settingsPart("intelligence-verdict-acct_phone_personal").exists, "An allowance that lasts says nothing more")
        waitForSteadyTarget(score)
        picture("settings-intelligence-scores")
        settingsShows(settingsPart("intelligence-scores"), "Each number is an account's score: how soon its allowance should be used.")
        XCTAssertEqual(settingsPart("intelligence-sign-in-acct_phone_work").label, "Sign in on Test Mac mini.")
        // A stale reading keeps its last figure.
        XCTAssertTrue(settingsPart("intelligence-meter-credits").label.hasPrefix("credits, 57%"))
        // The captain's choice: the page shows the allowance only. The computer's own card asking for that sign-in
        // waits on the home screen behind this sheet, so the rows are read, not the whole app.
        XCTAssertEqual(app.switches.count, 0, "Nothing on Intelligence changes an account")
        for account in accounts { XCTAssertEqual(account.buttons.count, 0, "An account's row has nothing to press") }
        settingsShows(settingsPart("intelligence-foot"), "Sign-ins stay on Test Mac mini.")
        // INF-10022: a pay-per-use account with no allowance reader says what it spent this month, its replies with no
        // price counted.
        let month = settingsPart("intelligence-state-acct_phone_metered")
        settingsShows(month, "About $0.0036 this month, estimated · 1 reply had no price")

        let later = try await home("settings-allowance")
        let left = try XCTUnwrap(later["session"] as? Int)
        let follows = NSPredicate { _, _ in session.exists && session.label.hasPrefix("session, \(left)%") }
        XCTAssertEqual(waitForPhonePredicate(follows, object: nil, timeout: 30), .completed, session.label)
        for _ in 0..<3 where month.frame.maxY > app.frame.maxY - 40 { app.swipeUp(velocity: .slow) }
        waitForSteadyTarget(month)
        picture("settings-intelligence")
        try await settingsIntelligenceComputers(first: accounts[0])
    }

    /// INF-16373's approved plan, from the captain's "can we create tabs to organize different machines here?": with a
    /// second computer that runs work, Intelligence picks one computer at a time, the first mate's first, and a
    /// computer waiting for a sign-in or out of reach reads why to VoiceOver, as its tab does on the computer.
    private func settingsIntelligenceComputers(first: XCUIElement) async throws {
        let home = app.buttons["intelligence-computer-home"], other = app.buttons["intelligence-computer-dev_phone_builder"]
        for _ in 0..<4 where !(home.exists && home.isHittable) { app.swipeDown(velocity: .slow) }
        XCTAssertTrue(other.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertLessThan(home.frame.minX, other.frame.minX, "The first mate's computer comes first")
        XCTAssertTrue(home.isSelected, "Intelligence opens on the first mate's computer")
        XCTAssertEqual(home.label, "Test Mac mini: 4 accounts · 1 needs a sign-in")
        // Never reached since its computer started, Builder Mac reads connecting or out of reach.
        XCTAssertTrue(other.label.hasPrefix("Builder Mac: "), other.label)
        let group = settingsPart("intelligence-group-dev_phone_builder")
        XCTAssertFalse(group.exists, "Another computer's accounts wait behind its pick")

        tapOnPhone(other, repeatDiscarded: false)
        XCTAssertTrue(group.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(first.waitForAbsence(timeout: 10), "One computer's accounts show at a time")
        let away = settingsPart("intelligence-away-dev_phone_builder")
        XCTAssertTrue(away.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(other.label, "Builder Mac: \(away.label)", "VoiceOver reads the pick by the group's own away note")
        waitForSteadyTarget(group)
        picture("settings-intelligence-computers")

        // From a keyboard the pick is the page's first stop, and the left arrow steps it back to the first mate's computer.
        app.typeKey(XCUIKeyboardKey.downArrow.rawValue, modifierFlags: [])
        app.typeKey(XCUIKeyboardKey.leftArrow.rawValue, modifierFlags: [])
        XCTAssertTrue(first.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(group.waitForAbsence(timeout: 10), app.debugDescription)
    }

    /// INF-489's approved plan with its final rows: Find with its count, then each rule in two lines, its schedule or
    /// its state and schedule, with no action on the row; a rule's one action is on its own page.
    private func settingsAutomation(morning: String, weekly: String, draft: String, once: String) async throws {
        let pauseAll = app.buttons["automation-pause-all"], find = app.textFields["automation-find"]
        XCTAssertTrue(pauseAll.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(find.placeholderValue, "Find in 4 automations")
        settingsShows(settingsPart("automation-rules"), "Schedules and events")
        let rows = [
            (morning, ["Morning summary", "Running · Every day at 8:00 AM"]),
            (weekly, ["Check for outdated packages", "Paused · Mondays at 9:30 AM"]),
            (draft, ["Friday wrap-up", "Draft · Fridays at 4:00 PM"]),
            (once, ["Release notes reminder", "Done · Once, "]),
        ]
        for (id, words) in rows { for said in words { settingsShows(app.buttons["automation-rule-\(id)"], said) } }
        let first = app.buttons["automation-rule-\(morning)"]
        for (id, _) in rows {
            XCTAssertEqual(app.buttons["automation-rule-\(id)"].frame.height, first.frame.height, accuracy: 0.5, "Always two lines: \(id)")
        }
        for action in ["pause", "resume", "review"] {
            let onRow = NSPredicate(format: "identifier BEGINSWITH %@ AND identifier != %@", "automation-\(action)-", "automation-pause-all")
            XCTAssertEqual(app.buttons.matching(onRow).count, 0,
                           "No action on a row: \(action)")
        }
        settingsShows(settingsPart("automation-foot"), "Test Mac mini")
        try await appearances("settings-automation", showing: first)

        // Down rests on Find, Down again on the first rule, and Return opens it; there Down rests on Pause and Return presses it.
        let state = app.staticTexts["rule-state"], name = app.staticTexts["phone-settings-page-name"]
        waitForSteadyTarget(first)
        app.typeKey(XCUIKeyboardKey.downArrow.rawValue, modifierFlags: [])
        app.typeKey(XCUIKeyboardKey.downArrow.rawValue, modifierFlags: [])
        app.typeKey("\n", modifierFlags: [])
        XCTAssertTrue(app.buttons["rule-pause"].waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(name.label, "Morning summary")
        waitUntilEnabled(app.buttons["rule-pause"])
        app.typeKey(XCUIKeyboardKey.downArrow.rawValue, modifierFlags: [])
        app.typeKey("\n", modifierFlags: [])
        XCTAssertTrue(app.buttons["rule-resume"].waitForPresence(timeout: 20), app.debugDescription)
        try await settingsKeeps("rules.morning.state", "paused")
        try await pressPhoneKey("[", modifiers: .command, in: app)
        XCTAssertTrue(pauseAll.waitForPresence(timeout: 10), app.debugDescription)

        waitForSteadyTarget(app.buttons["automation-rule-\(weekly)"])
        tapOnPhone(app.buttons["automation-rule-\(weekly)"], repeatDiscarded: false)
        XCTAssertTrue(app.buttons["rule-resume"].waitForPresence(timeout: 10), app.debugDescription)
        waitUntilEnabled(app.buttons["rule-resume"])
        tapOnPhone(app.buttons["rule-resume"], repeatDiscarded: false)
        XCTAssertTrue(app.buttons["rule-pause"].waitForPresence(timeout: 20), app.debugDescription)
        try await settingsKeeps("rules.weekly.state", "enabled")
        try await pressPhoneKey("[", modifiers: .command, in: app)
        XCTAssertTrue(pauseAll.waitForPresence(timeout: 10), app.debugDescription)
        settingsShows(app.buttons["automation-rule-\(weekly)"], "Mondays at 9:30 AM")

        waitForSteadyTarget(pauseAll)
        tapOnPhone(pauseAll, repeatDiscarded: false)
        let confirm = app.buttons["automation-pause-all-confirm"].firstMatch
        XCTAssertTrue(confirm.waitForPresence(timeout: 10), app.debugDescription)
        try await settingsKeeps("rules.weekly.state", "enabled")
        waitForSteadyTarget(confirm)
        tapOnPhone(confirm, repeatDiscarded: false)
        settingsShows(app.buttons["automation-rule-\(weekly)"], "Paused · Mondays at 9:30 AM")
        try await settingsKeeps("rules.weekly.state", "paused")
        try await settingsKeeps("rules.morning.state", "paused")

        // Find keeps the rules whose name, prompt or schedule holds every word, and says so when none does.
        focusForPhoneTyping(find, in: app)
        find.typeText("friday")
        XCTAssertTrue(first.waitForAbsence(timeout: 10), app.debugDescription)
        XCTAssertTrue(app.buttons["automation-rule-\(draft)"].exists, app.debugDescription)
        picture("settings-automation-find")
        find.typeText(" harvest")
        settingsShows(settingsPart("automation-empty"), "Nothing matches.")
        find.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: "friday harvest".count))
        XCTAssertTrue(first.waitForPresence(timeout: 10), app.debugDescription)
        try await dismissKeyboardForProbe()

        waitForSteadyTarget(app.buttons["automation-rule-\(morning)"])
        tapOnPhone(app.buttons["automation-rule-\(morning)"], repeatDiscarded: false)
        XCTAssertTrue(state.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(state.label, "Paused")
        XCTAssertEqual(name.label, "Morning summary")
        XCTAssertTrue(settingsFact("Project", "Website").waitForPresence(timeout: 10), app.debugDescription)
        let prompt = settingsPart("rule-prompt")
        XCTAssertTrue(prompt.waitForPresence(timeout: 20), app.debugDescription)
        settingsShows(prompt, "Summarize what changed in the project since yesterday. It is ")
        XCTAssertFalse(settingsEveryWord(prompt).contains("{{"), "The prompt names its time, as the first mate gets it")
        XCTAssertTrue(app.buttons["rule-resume"].exists)
        XCTAssertTrue(settingsPart("rule-history-empty").waitForPresence(timeout: 20), app.debugDescription)
        try await appearances("settings-rule", showing: state)
        try await pressPhoneKey("[", modifiers: .command, in: app)
        XCTAssertTrue(pauseAll.waitForPresence(timeout: 10), app.debugDescription)

        waitForSteadyTarget(app.buttons["automation-rule-\(once)"])
        tapOnPhone(app.buttons["automation-rule-\(once)"], repeatDiscarded: false)
        XCTAssertTrue(state.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(state.label, "Done")
        XCTAssertEqual(name.label, "Release notes reminder")
        // It ran at its one time, so its prompt names that time, with nothing left to fill in.
        let ran = settingsPart("rule-prompt")
        settingsShows(ran, "Remind me to send the release notes. It is ")
        XCTAssertFalse(settingsEveryWord(ran).contains("{{"), settingsEveryWord(ran))
        let sent = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH %@", "rule-run-prompt-")).firstMatch
        XCTAssertTrue(sent.waitForPresence(timeout: 20), app.debugDescription)
        let run = app.descendants(matching: .any).matching(NSPredicate(format: "identifier MATCHES %@", "rule-run-[0-9]+")).firstMatch
        XCTAssertFalse(settingsEveryWord(run).contains("Remind me to send the release notes."), "The prompt stays folded until asked for")
        waitForSteadyTarget(sent)
        tapOnPhone(sent, repeatDiscarded: false)
        settingsShows(run, "Remind me to send the release notes. It is ")
        XCTAssertFalse(settingsEveryWord(run).contains("{{"))
        picture("settings-rule-ran")
        try await pressPhoneKey("[", modifiers: .command, in: app)
        XCTAssertTrue(pauseAll.waitForPresence(timeout: 10), app.debugDescription)

        // A draft turns on only from the computer's review, which its page opens: there Down rests on Back, Down
        // again on Turn on, and Return presses it.
        waitForSteadyTarget(app.buttons["automation-rule-\(draft)"])
        tapOnPhone(app.buttons["automation-rule-\(draft)"], repeatDiscarded: false)
        let review = app.buttons["rule-review"]
        XCTAssertTrue(review.waitForPresence(timeout: 10), app.debugDescription)
        waitForSteadyTarget(review)
        tapOnPhone(review, repeatDiscarded: false)
        let turnOn = app.buttons["review-turn-on"]
        XCTAssertTrue(turnOn.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(name.label, "Turn on this automation?")
        XCTAssertEqual(app.staticTexts["review-rule"].label, "Friday wrap-up")
        XCTAssertTrue(settingsFact("Next runs").waitForPresence(timeout: 20), app.debugDescription)
        XCTAssertTrue(app.buttons["review-back"].exists)
        waitUntilEnabled(turnOn)
        try await settingsKeeps("rules.draft.state", "draft")
        waitForSteadyTarget(turnOn)
        picture("settings-review")
        app.typeKey(XCUIKeyboardKey.downArrow.rawValue, modifierFlags: [])
        app.typeKey(XCUIKeyboardKey.downArrow.rawValue, modifierFlags: [])
        app.typeKey("\n", modifierFlags: [])
        XCTAssertTrue(app.buttons["rule-pause"].waitForPresence(timeout: 20), app.debugDescription)
        XCTAssertEqual(name.label, "Friday wrap-up", "Turn on returns to the rule's own page")
        try await settingsKeeps("rules.draft.state", "enabled")
        // Making, changing and deleting a rule stay on the computer.
        for words in ["New automation", "Edit", "Delete"] { XCTAssertFalse(app.buttons[words].exists, words) }
        try await pressPhoneKey("[", modifiers: .command, in: app)
        XCTAssertTrue(pauseAll.waitForPresence(timeout: 10), app.debugDescription)
    }

    /// INF-489's approved plan, part iphone-programs, with its final rows: always two lines, the reason on a program to look
    /// at and otherwise the schedule. Data: the reading a real list printed (tests/fixtures/programs-reading.json).
    private func settingsPrograms() async throws {
        let jellyfin = app.buttons["program-docker:jellyfin@nas"], status = app.staticTexts["programs-status"]
        let look = settingsPart("programs-to-look-at"), nas = settingsPart("programs-group:nas")
        XCTAssertTrue(jellyfin.waitForPresence(timeout: 20), app.debugDescription)
        settingsShows(status, "Last read 3 hr ago.")
        settingsShows(look, "To look at")
        settingsShows(look, "3")
        settingsShows(jellyfin, "Its container says it is unhealthy")
        settingsShows(app.buttons["program-computer:media-box"], "Couldn't be read in full: ")
        settingsShows(app.buttons["program-launchd:com.google.GoogleUpdater.wake@studio"], "Not running · every hour")
        let faces = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH %@", "program-")).allElementsBoundByIndex
        XCTAssertEqual(faces.count, 17, "Sixteen programs and the computer that could not be read")
        for face in faces { XCTAssertEqual(face.frame.height, jellyfin.frame.height, accuracy: 0.5, "Always two lines: \(face)") }
        try await appearances("settings-programs", showing: jellyfin)

        // Down rests on Find, then on each row: the computer, the recordings, then Jellyfin, which Return opens.
        waitForSteadyTarget(jellyfin)
        for _ in 0..<4 { app.typeKey(XCUIKeyboardKey.downArrow.rawValue, modifierFlags: []) }
        app.typeKey("\n", modifierFlags: [])
        let state = settingsPart("program-state")
        XCTAssertTrue(state.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(state.label, "Running · always on · NAS")
        XCTAssertEqual(app.staticTexts["phone-settings-page-name"].label, "Jellyfin")
        XCTAssertTrue(app.staticTexts["Its container says it is unhealthy"].exists, app.debugDescription)
        for term in ["What it is for", "What runs", "Last result", "Log", "To stop or remove it"] {
            XCTAssertTrue(settingsFact(term).exists, "\(term)\n\(app.debugDescription)")
        }
        XCTAssertFalse(app.buttons["programs-refresh"].exists, "A program's page has Ask about this alone")
        try await appearances("settings-program", showing: state)
        let ask = app.buttons["program-ask"], box = keyboardInput("message-box")
        tapOnPhone(ask, repeatDiscarded: false)
        let draft = "About “Jellyfin”: "
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "value == %@", draft), object: box, timeout: 10), .completed,
                       "\(String(describing: box.value))")
        focusForPhoneTyping(box, in: app)
        box.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: draft.count))
        try await dismissKeyboardForProbe()
        try await pressPhoneKey("[", modifiers: .command, in: app)
        XCTAssertTrue(jellyfin.waitForPresence(timeout: 10), app.debugDescription)

        let find = app.textFields["programs-find"]
        focusForPhoneTyping(find, in: app)
        find.typeText("syncthing")
        XCTAssertTrue(jellyfin.waitForAbsence(timeout: 10), app.debugDescription)
        XCTAssertTrue(app.buttons["program-docker:syncthing@nas"].exists && app.buttons["program-app:syncthing@media-box"].exists)
        picture("settings-programs-find")
        find.typeText(" nothing")
        settingsShows(settingsPart("programs-empty"), "No programs match.")
        find.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: "syncthing nothing".count))
        XCTAssertTrue(jellyfin.waitForPresence(timeout: 10), app.debugDescription)
        try await dismissKeyboardForProbe()

        // Refresh holds the list until the computer's list answers, here after six seconds with Jellyfin well again.
        _ = try await home("programs-mend")
        let refresh = app.buttons["programs-refresh"]
        waitUntilEnabled(refresh)
        tapOnPhone(refresh, repeatDiscarded: false)
        settingsShows(status, "Reading…")
        XCTAssertFalse(refresh.isEnabled)
        settingsShows(look, "3")
        picture("settings-programs-refreshing")
        tapOnPhone(jellyfin, repeatDiscarded: false)
        XCTAssertTrue(status.label.hasPrefix("Reading…"), "The held list takes no press, and the press came while it was held")
        settingsShows(status, "Last read just now.")
        settingsShows(look, "2")
        XCTAssertLessThan(nas.frame.minY, jellyfin.frame.minY, "Jellyfin is back under its computer")

        // A list that fails leaves the rows and says so; Command-R asks as Refresh does.
        _ = try await home("programs-fail")
        waitUntilEnabled(refresh)
        try await pressPhoneKey("r", modifiers: .command, in: app)
        settingsShows(status, "Couldn't read the list at ")
        XCTAssertTrue(jellyfin.exists, "The last reading stays up")
        picture("settings-programs-failed")

        _ = try await home("offline")
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in self.settingsEveryWord(status).contains("Test Mac mini is out of reach") },
                                             object: nil, timeout: 35), .completed, app.debugDescription)
        XCTAssertTrue(jellyfin.exists, "The last reading stays up out of reach")
        XCTAssertFalse(refresh.isEnabled, "Refresh waits for the computer")
        picture("settings-programs-away")
        _ = try await home("online")
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in !self.settingsEveryWord(status).contains("out of reach") },
                                             object: nil, timeout: 35), .completed, app.debugDescription)
        app.swipeUp()
        waitForSteadyTarget(app.buttons["program-timer:apt-daily@vps"])
        picture("settings-programs-end")
    }

    /// INF-489's approved plan with its final rows: Find with its count, each area under its head and count, one line
    /// per feature, the superseded ones last; a feature opens to its words, why the fork has it, Ask about this and its
    /// star. Data: the computer's own build, so the rows are this repository's FORK.md.
    private func settingsFeatures() async throws {
        let chevrons = app.buttons["fork-feature-select-chevrons"], goLive = app.buttons["fork-feature-go-live-build"]
        let superseded = app.buttons["fork-feature-crew-work-titles"], find = app.textFields["fork-find"]
        XCTAssertTrue(chevrons.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(find.placeholderValue?.hasPrefix("Find in ") == true, String(describing: find.placeholderValue))
        settingsShows(settingsPart("fork-Settings"), "Settings")
        for _ in 0..<20 where !superseded.exists || superseded.frame.maxY > app.frame.maxY - 40 { app.swipeUp(velocity: .slow) }
        XCTAssertTrue(settingsPart("fork-Superseded by upstream").exists, app.debugDescription)
        XCTAssertLessThan(goLive.frame.maxY, superseded.frame.minY, "Superseded rows are last")
        XCTAssertEqual(superseded.frame.height, chevrons.frame.height, accuracy: 0.5, "Always one line")
        for _ in 0..<20 where !chevrons.isHittable { app.swipeDown(velocity: .fast) }
        try await appearances("settings-features", showing: chevrons)

        // Down rests on Find, Down again on the first feature, and Return opens it.
        waitForSteadyTarget(chevrons)
        app.typeKey(XCUIKeyboardKey.downArrow.rawValue, modifierFlags: [])
        app.typeKey(XCUIKeyboardKey.downArrow.rawValue, modifierFlags: [])
        app.typeKey("\n", modifierFlags: [])
        let area = app.staticTexts["fork-feature-area"], name = app.staticTexts["phone-settings-page-name"]
        XCTAssertTrue(area.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(name.label, "Select chevrons")
        XCTAssertEqual(area.label, "Settings")
        settingsShows(settingsPart("fork-feature-why"), "padding cannot move it")
        try await appearances("settings-feature", showing: area)
        let ask = app.buttons["fork-feature-ask"], box = keyboardInput("message-box")
        tapOnPhone(ask, repeatDiscarded: false)
        let draft = "About “Select chevrons”: "
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "value == %@", draft), object: box, timeout: 10), .completed,
                       "\(String(describing: box.value))")
        focusForPhoneTyping(box, in: app)
        box.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: draft.count))
        try await dismissKeyboardForProbe()

        // The star: Down rests on Ask about this, Down again on the star, Return stars it, then Space takes it back.
        let star = app.buttons["fork-star-Select chevrons"]
        XCTAssertFalse(star.isSelected)
        waitForSteadyTarget(star)
        app.typeKey(XCUIKeyboardKey.downArrow.rawValue, modifierFlags: [])
        app.typeKey(XCUIKeyboardKey.downArrow.rawValue, modifierFlags: [])
        app.typeKey("\n", modifierFlags: [])
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in star.isSelected }, object: nil, timeout: 20), .completed, app.debugDescription)
        app.typeKey(" ", modifierFlags: [])
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in !star.isSelected }, object: nil, timeout: 20), .completed, app.debugDescription)
        try await pressPhoneKey("[", modifiers: .command, in: app)
        XCTAssertTrue(goLive.waitForPresence(timeout: 10), app.debugDescription)

        waitForSteadyTarget(goLive)
        tapOnPhone(goLive, repeatDiscarded: false)
        let second = app.buttons["fork-star-Go-live build"]
        XCTAssertTrue(second.waitForPresence(timeout: 10), app.debugDescription)
        waitForSteadyTarget(second)
        tapOnPhone(second, repeatDiscarded: false)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in second.isSelected }, object: nil, timeout: 20), .completed, app.debugDescription)
        try await pressPhoneKey("[", modifiers: .command, in: app)
        XCTAssertTrue(goLive.waitForPresence(timeout: 10), app.debugDescription)
        settingsShows(goLive, "Starred")

        // Go-live build sits far down the list, and Back keeps the list where it was.
        // The field reads hittable with only its lower edge in the list, and a tap on its centre then misses it.
        let list = app.scrollViews.containing(.textField, identifier: "fork-find").firstMatch
        for _ in 0..<20 where !find.isHittable || find.frame.minY < list.frame.minY { app.swipeDown(velocity: .fast) }
        focusForPhoneTyping(find, in: app)
        find.typeText("padding cannot move")
        XCTAssertTrue(goLive.waitForAbsence(timeout: 10), app.debugDescription)
        XCTAssertTrue(chevrons.exists, app.debugDescription)
        picture("settings-features-find")
        find.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: "padding cannot move".count))
        XCTAssertTrue(goLive.waitForPresence(timeout: 10), app.debugDescription)
        try await dismissKeyboardForProbe()

        // The stars are the computer's: they are there again when the page reads them anew.
        try await settingsBackToList()
        tapOnPhone(app.buttons["phone-settings-features"], repeatDiscarded: false)
        XCTAssertTrue(goLive.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(goLive, repeatDiscarded: false)
        XCTAssertTrue(second.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(second.isSelected)
        try await pressPhoneKey("[", modifiers: .command, in: app)
        XCTAssertTrue(goLive.waitForPresence(timeout: 10), app.debugDescription)
    }

    private func settingsUsage() async throws {
        let total = settingsPart("usage-total")
        XCTAssertTrue(total.waitForPresence(timeout: 10), app.debugDescription)
        settingsShows(total, "19.00M")
        settingsShows(settingsPart("usage-where-firstmate"), "First mate")
        settingsShows(settingsPart("usage-milestone"), "8 tasks finished")
        XCTAssertEqual(app.switches.count, 0, "Usage only shows")
        waitForSteadyTarget(total)
        picture("settings-usage")
        let unit = app.segmentedControls["usage-unit"]
        tapOnPhone(unit.buttons["Estimated $"], repeatDiscarded: false)
        settingsShows(total, "$29.54")
        // Down rests on the period; the right arrow moves it one along.
        let period = app.segmentedControls["usage-period"]
        XCTAssertTrue(period.buttons["Last 30 days"].isSelected)
        waitForSteadyTarget(total)
        app.typeKey(XCUIKeyboardKey.downArrow.rawValue, modifierFlags: [])
        app.typeKey(XCUIKeyboardKey.rightArrow.rawValue, modifierFlags: [])
        let all = period.buttons["All recorded time"]
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in all.isSelected }, object: nil, timeout: 20), .completed, app.debugDescription)
        settingsShows(total, "$29.54")
    }

    private func settingsProjects() async throws {
        let website = app.buttons["project-phone-website"]
        XCTAssertTrue(website.waitForPresence(timeout: 10), app.debugDescription)
        settingsShows(website, "Website")
        settingsShows(app.buttons["project-phone-app"], "Field notes")
        settingsShows(settingsPart("projects-foot"), "Test Mac mini")
        waitForSteadyTarget(website)
        picture("settings-projects")
        tapOnPhone(website, repeatDiscarded: false)
        let rigor = app.segmentedControls["project-rigor"]
        XCTAssertTrue(rigor.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(rigor.buttons["Default"].isSelected)
        XCTAssertEqual(app.staticTexts["phone-settings-page-name"].label, "Website")
        waitForSteadyTarget(rigor)
        picture("settings-project")

        // Every project starts at Ask me for its decision cards (the approved plan for issue #287). Down rests on each
        // place changes can go, on Ask before merging, on the merge notes' info mark and their switch, which Return
        // turns off (the approved plan for issue #1391), then on Decision cards, where the right arrow chooses
        // Recommend defaults; one more Down rests on Rigor, where it chooses Careful. The places are counted from the
        // page, since the computer offers batched pull requests only while that runbook is on.
        let cards = app.segmentedControls["project-decision-cards"]
        XCTAssertTrue(cards.buttons["Ask me"].isSelected, app.debugDescription)
        let places = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH %@", "project-delivery-")).count
        let notes = app.switches["project-merge-notes"]
        XCTAssertEqual(notes.value as? String, "1", "Merge notes start on")
        for _ in 0..<(places + 3) { app.typeKey(XCUIKeyboardKey.downArrow.rawValue, modifierFlags: []) }
        app.typeKey("\n", modifierFlags: [])
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in notes.value as? String == "0" }, object: nil, timeout: 20), .completed, app.debugDescription)
        try await settingsKeeps("projects.phone-website.mergeNotes", "false")
        let explains = app.buttons["project-merge-notes-info"]
        tapOnPhone(explains, repeatDiscarded: false)
        let explained = app.staticTexts["project-merge-notes-words"]
        XCTAssertTrue(explained.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(explained.label.contains("On, work that merges on its own"), explained.label)
        XCTAssertTrue(explained.label.contains("Off, it leaves none"), explained.label)
        picture("settings-project-merge-notes")
        // Across the words under Decision cards, clear of the explanation on both devices: a drag down would scroll the page.
        dragOutsidePopoverOnPhone(cards.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 1.5)), by: CGVector(dx: -20, dy: 0))
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in !explained.exists }, object: nil, timeout: 10), .completed, app.debugDescription)
        waitUntilEnabled(cards)
        app.typeKey(XCUIKeyboardKey.downArrow.rawValue, modifierFlags: [])
        app.typeKey(XCUIKeyboardKey.rightArrow.rawValue, modifierFlags: [])
        let recommend = cards.buttons["Recommend defaults"]
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in recommend.isSelected }, object: nil, timeout: 20), .completed, app.debugDescription)
        try await settingsKeeps("projects.phone-website.decisionCards", "recommend")

        waitUntilEnabled(rigor)
        app.typeKey(XCUIKeyboardKey.downArrow.rawValue, modifierFlags: [])
        app.typeKey(XCUIKeyboardKey.rightArrow.rawValue, modifierFlags: [])
        let careful = rigor.buttons["Careful"]
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in careful.isSelected }, object: nil, timeout: 20), .completed, app.debugDescription)
        try await settingsKeeps("projects.phone-website.rigor", "reviewed")

        // Every control of a project waits while one of its changes waits for the computer's answer, and ignores a tap
        // until then. Careful can show before that answer: the computer broadcasts the change first, and the reading
        // the broadcast starts can come back first. So each tap after a change waits for its control to take input.
        let asks = app.switches["project-asks"]
        XCTAssertEqual(asks.value as? String, "1", "It asks before merging")
        waitUntilEnabled(asks)
        toggleOnPhone(asks, repeatDiscarded: false)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in asks.value as? String == "0" }, object: nil, timeout: 20), .completed, app.debugDescription)
        try await settingsKeeps("projects.phone-website.autonomy", "true")

        let local = app.buttons["project-delivery-local-only"]
        waitUntilEnabled(local)
        tapOnPhone(local, repeatDiscarded: false)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in local.isSelected }, object: nil, timeout: 20), .completed, app.debugDescription)
        try await settingsKeeps("projects.phone-website.delivery", "local-only")

        // A cost limit of its own starts at the app's amount; a typed one is kept as typed.
        let cost = app.segmentedControls["project-cost"], own = cost.buttons["Own amount"]
        waitUntilEnabled(own)
        tapOnPhone(own, repeatDiscarded: false)
        let amount = app.textFields["project-cost-amount"]
        XCTAssertTrue(amount.waitForPresence(timeout: 20), app.debugDescription)
        let save = app.buttons["project-cost-save"]
        XCTAssertFalse(save.isEnabled, "Nothing to save until the amount changes")
        focusForPhoneTyping(amount, in: app)
        amount.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 4) + "75")
        waitUntilEnabled(save)
        // The field lifts the card above the keyboard while the message box steps aside, as a panel card's field does.
        let keyboard = app.keyboards.firstMatch
        XCTAssertTrue(keyboard.waitForPresence(timeout: 10), app.debugDescription)
        let typing = NSPredicate { _, _ in amount.frame.maxY <= keyboard.frame.minY + 0.5 }
        XCTAssertEqual(waitForPhonePredicate(typing, object: nil, timeout: 10), .completed, "The field types above the keyboard: \(amount.frame) \(keyboard.frame)")
        XCTAssertTrue(settingsPart("phone-composer-aside").waitForPresence(timeout: 10), "The message box steps aside: \(app.debugDescription)")
        picture("settings-project-amount-keyboard")
        tapOnPhone(save, repeatDiscarded: false)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in !save.isEnabled }, object: nil, timeout: 20), .completed, app.debugDescription)
        try await settingsKeeps("projects.phone-website.costLimit.usd", "75")
        XCTAssertFalse(settingsPart("phone-settings-problem").exists, "Every change went through")

        try await pressPhoneKey("[", modifiers: .command, in: app)
        XCTAssertTrue(website.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(settingsPart("phone-composer-aside").waitForAbsence(timeout: 10), "The message box comes back once the field is gone")
    }

    /// INF-489's approved plan with its final rows: Find with its count, then yours, built in and each project's, one
    /// line each with Off at the end of one turned off; a runbook's switch is on its own page.
    private func settingsRunbooks() async throws {
        let delivery = app.buttons["runbook-row-delivery"], sequences = app.buttons["runbook-row-sequences"]
        let find = app.textFields["runbooks-find"]
        XCTAssertTrue(delivery.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(find.placeholderValue?.hasPrefix("Find in ") == true, String(describing: find.placeholderValue))
        settingsShows(settingsPart("runbooks-builtin"), "Built in")
        XCTAssertFalse(settingsEveryWord(delivery).contains("Off"), settingsEveryWord(delivery))
        XCTAssertEqual(delivery.frame.height, sequences.frame.height, accuracy: 0.5, "Always one line")
        settingsShows(settingsPart("runbooks-foot"), "Test Mac mini")
        try await appearances("settings-runbooks", showing: delivery)

        waitForSteadyTarget(delivery)
        tapOnPhone(delivery, repeatDiscarded: false)
        let on = app.switches["runbook-delivery"], state = settingsPart("runbook-state")
        XCTAssertTrue(on.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(on.value as? String, "1")
        settingsShows(state, "On")
        try await appearances("settings-runbook", showing: on)
        toggleOnPhone(on, repeatDiscarded: false)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in on.value as? String == "0" }, object: nil, timeout: 20), .completed, app.debugDescription)
        settingsShows(state, "Off")
        try await settingsKeeps("runbooks.delivery", "false")
        // Down rests on the switch, and Return turns it.
        waitUntilEnabled(on)
        app.typeKey(XCUIKeyboardKey.downArrow.rawValue, modifierFlags: [])
        app.typeKey("\n", modifierFlags: [])
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in on.value as? String == "1" }, object: nil, timeout: 20), .completed, app.debugDescription)
        try await settingsKeeps("runbooks.delivery", "true")
        // A runbook's switch waits for its own change's answer as a project's controls do.
        waitUntilEnabled(on)
        app.typeKey("\n", modifierFlags: [])
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in on.value as? String == "0" }, object: nil, timeout: 20), .completed, app.debugDescription)
        try await settingsKeeps("runbooks.delivery", "false")
        try await pressPhoneKey("[", modifiers: .command, in: app)
        XCTAssertTrue(delivery.waitForPresence(timeout: 10), app.debugDescription)
        settingsShows(delivery, "Off")

        focusForPhoneTyping(find, in: app)
        find.typeText("zzzz")
        settingsShows(settingsPart("runbooks-empty"), "No runbooks match.")
        find.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 4))
        XCTAssertTrue(delivery.waitForPresence(timeout: 10), app.debugDescription)
        try await dismissKeyboardForProbe()

        try await settingsAddedRunbook()
        try await settingsProjectRunbooks()
    }

    /// INF-17153's approved plan, part "updates-and-withdrawals": a runbook added from Community names its author and
    /// version on its own page and says a newer one is listed. Update puts the update's card up on the phone, Update it brings the new
    /// version in, and Remove asks once before the computer removes it.
    private func settingsAddedRunbook() async throws {
        let row = app.buttons["runbook-row-standup-notes"], remove = app.buttons["runbook-remove-standup-notes"]
        let update = app.buttons["runbook-update-standup-notes"]
        settingsScroll(to: row)
        waitForSteadyTarget(row)
        tapOnPhone(row, repeatDiscarded: false)
        XCTAssertTrue(remove.waitForPresence(timeout: 10), app.debugDescription)
        settingsShows(settingsPart("runbook-from-standup-notes"), "By ana-r")
        settingsShows(settingsPart("runbook-from-standup-notes"), "version 1.0.0")
        XCTAssertTrue(update.exists, app.debugDescription)
        waitForSteadyTarget(remove)
        picture("settings-runbooks-added")
        tapOnPhone(update, repeatDiscarded: false)
        XCTAssertTrue(app.staticTexts["Its card is waiting for your answer."].waitForPresence(timeout: 20), app.debugDescription)
        tapOnPhone(app.buttons["close-phone-settings"])
        XCTAssertTrue(app.buttons["close-phone-settings"].waitForAbsence(timeout: 10))
        let card = "Update Standup notes?", take = app.buttons["card-action-add"]
        XCTAssertTrue(app.staticTexts["card-title"].waitForPresence(timeout: 20), app.debugDescription)
        showCard(card)
        waitForShownBodyRevealed()
        picture("settings-runbook-update-card")
        try await settingsKeeps("runbookVersions.standup-notes", "1.0.0")
        reveal(take)
        waitUntilEnabled(take)
        tapOnPhone(take, repeatDiscarded: false)
        XCTAssertTrue(cardHeading(card).waitForAbsence(timeout: 20), app.debugDescription)
        let version = try await readPhoneUntil(20, read: {
            (try await home("settings-state", method: "GET")["runbookVersions"] as? [String: String])?["standup-notes"]
        }) { $0 == "1.1.0" }
        XCTAssertEqual(version, "1.1.0")

        // INF-330's approved plan, part phone-card: the gear brings Settings back on the page it was hidden on, here
        // the runbook's own page.
        tapOnPhone(app.buttons["phone-settings"], repeatDiscarded: false)
        XCTAssertTrue(remove.waitForPresence(timeout: 20), app.debugDescription)
        settingsShows(settingsPart("runbook-from-standup-notes"), "version 1.1.0")
        XCTAssertTrue(update.waitForAbsence(timeout: 10), app.debugDescription)
        waitForSteadyTarget(remove)
        tapOnPhone(remove, repeatDiscarded: false)
        let question = app.alerts.firstMatch
        XCTAssertTrue(question.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(question.buttons["Keep"], repeatDiscarded: false)
        XCTAssertTrue(question.waitForAbsence(timeout: 10), app.debugDescription)
        try await settingsKeeps("runbooks.standup-notes", "true")
        waitForSteadyTarget(remove)
        tapOnPhone(remove, repeatDiscarded: false)
        XCTAssertTrue(question.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(question.buttons["Remove"], repeatDiscarded: false)
        // Its page goes with it, back to the list it is no longer in.
        XCTAssertTrue(remove.waitForAbsence(timeout: 20), app.debugDescription)
        XCTAssertTrue(app.textFields["runbooks-find"].waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertFalse(row.exists, app.debugDescription)
        try await settingsKeeps("runbooks.standup-notes", "nil")
    }

    private func settingsScroll(to element: XCUIElement) {
        for _ in 0..<12 where !element.exists || element.frame.maxY > app.frame.maxY - 40 { app.swipeUp(velocity: .slow) }
        XCTAssertTrue(element.waitForPresence(timeout: 10), app.debugDescription)
    }

    /// INF-14675's approved plan, part 1, done-when 7: the website's own files bring runbooks under its own group, one
    /// only offered, off, and one whose change waits for Apply on its page.
    private func settingsProjectRunbooks() async throws {
        let release = "release@phone-website", review = "review@phone-website"
        let offered = app.buttons["runbook-row-\(review)"], released = app.buttons["runbook-row-\(release)"]
        settingsScroll(to: offered)
        settingsShows(offered, "Off")
        XCTAssertFalse(settingsEveryWord(released).contains("Off"), settingsEveryWord(released))
        waitForSteadyTarget(offered)
        picture("settings-runbooks-projects")

        tapOnPhone(released, repeatDiscarded: false)
        let apply = app.buttons["runbook-apply-\(release)"]
        XCTAssertTrue(apply.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertEqual(app.switches["runbook-\(release)"].value as? String, "1")
        settingsShows(settingsPart("runbook-from-\(release)"), "From Website at")
        waitForSteadyTarget(apply)
        picture("settings-runbook-project")
        try await settingsKeeps("runbookChanges.release", "waiting")
        tapOnPhone(apply, repeatDiscarded: false)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in !apply.exists }, object: nil, timeout: 20), .completed, app.debugDescription)
        try await settingsKeeps("runbookChanges.release", "none")
        try await pressPhoneKey("[", modifiers: .command, in: app)
        XCTAssertTrue(offered.waitForPresence(timeout: 10), app.debugDescription)
    }

    private func settingsBackToList() async throws {
        let back = app.buttons["phone-settings-back"]
        XCTAssertTrue(back.waitForPresence(timeout: 10), app.debugDescription)
        waitForSteadyTarget(back)
        try await pressPhoneKey("[", modifiers: .command, in: app)
        XCTAssertTrue(phoneSettingsSides.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(back.waitForAbsence(timeout: 10), "Back leaves the page once its transition finishes")
    }

    private func settingsPart(_ id: String) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: id).firstMatch
    }

    /// A page's fact by its term, and its value when one is given: a fact reads as its term, then its value.
    private func settingsFact(_ term: String, _ value: String? = nil) -> XCUIElement {
        let says = value.map { NSPredicate(format: "label BEGINSWITH %@ AND label CONTAINS %@", term, $0) }
            ?? NSPredicate(format: "label BEGINSWITH %@", term)
        return app.descendants(matching: .any).matching(says).firstMatch
    }

    private func settingsEveryWord(_ element: XCUIElement) -> String {
        guard element.exists else { return "" }
        return ([element.label] + element.descendants(matching: .staticText).allElementsBoundByIndex.map(\.label)).joined(separator: "\n")
    }

    private func settingsShows(_ element: XCUIElement, _ words: String, file: StaticString = #filePath, line: UInt = #line) {
        let says = NSPredicate { _, _ in self.settingsEveryWord(element).contains(words) }
        XCTAssertEqual(waitForPhonePredicate(says, object: nil, timeout: 20), .completed,
                       "\(words) is not in \(settingsEveryWord(element))\n\(app.debugDescription)", file: file, line: line)
    }

    /// What the computer holds at a dotted path of `settings-state`, read once after the page showed the change.
    private func settingsKeeps(_ path: String, _ expected: String, file: StaticString = #filePath, line: UInt = #line) async throws {
        let kept = try await settingsHeld(path)
        XCTAssertEqual(kept, expected, path, file: file, line: line)
    }

    /// As `settingsKeeps`, for a change the computer finishes after the phone has shown its answer.
    private func settingsHolds(_ path: String, _ expected: String, file: StaticString = #filePath, line: UInt = #line) async throws {
        let kept = try await readPhoneUntil(30, read: { try await settingsHeld(path) }, until: { $0 == expected })
        XCTAssertEqual(kept, expected, path, file: file, line: line)
    }

    private func settingsHeld(_ path: String) async throws -> String {
        var value: Any? = try await home("settings-state", method: "GET")
        for key in path.split(separator: ".") { value = (value as? [String: Any])?[String(key)] }
        if let number = value as? NSNumber, CFGetTypeID(number) == CFBooleanGetTypeID() { return number.boolValue ? "true" : "false" }
        if let number = value as? NSNumber { return number.stringValue }
        if let words = value as? String { return words }
        return String(describing: value)
    }
}
