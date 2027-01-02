import notify
import XCTest

/// The call part (scripts/phone-test-plan.ts): its test and the steps only it takes.
extension PhoneJourney {
    /// Calls on the phone, from the approved call plan: the person's phone and tablet "start the same call with the home
    /// computer's first mate, using the live voice model picked on the home computer", and it "should feel like a phone
    /// call with the first mate", which knows "what card I'm looking at".
    /// Data: the disposable home with Grok Voice picked, whose voice is the stand-in for xAI's realtime address
    /// (tests/helpers/phoneCall.ts), and two first mate cards. The simulator has no microphone to speak into, so the app
    /// sends its own steady test tone as the captain's speech (PhoneCallSound.swift); what the voice says is fixed, so
    /// this shows what the phone and its computer send and draw, never what a real voice says or how a room sounds.
    /// Completion: the voice hears the tone, reads the card in front and brings forward the card it picks; the words, the
    /// mute, the spoken message and each end show on the phone; and no call is left open at the voice.
    func testCallTheFirstMate() async throws {
        app.launchEnvironment["INFINITARY_TEST_CALL_SPEECH"] = "tone"
        try await launchJoined()
        let added = try await home("call-card")
        let other = try XCTUnwrap(added["title"] as? String)
        let first = "Your phone is reading your Mac"
        showCard(first)

        // With no voice picked on the computer, the line says where to pick one and nothing is opened.
        _ = try await home("call-voice-unpicked")
        try await appearances("call-start", showing: callStart)
        tapOnPhone(callStart)
        callProblem("Pick a live voice model on Test Mac mini first, in Settings → Intelligence.")
        picture("call-no-voice")
        _ = try await home("call-voice-picked")

        // The call comes on with the card in front, and the voice hears the phone.
        tapOnPhone(app.buttons["call-problem-action"])
        callIsOn()
        XCTAssertFalse(app.staticTexts["call-problem"].exists, "Trying again takes the line away")
        XCTAssertFalse(callStart.exists, "One call at a time: the Call button is gone while one is on")
        try await callReads("The voice knows the card in front and hears the phone") {
            $0.opened == 1 && $0.instructions.contains(cardInFront(first)) && $0.loud > 0
        }

        try await callTurnFills()
        try await callVoiceIsCut()

        // Another card in front is the one the voice knows now.
        showCard(other)
        try await callReads("The voice knows the card now in front") { $0.instructions.contains(cardInFront(other)) && !$0.instructions.contains(cardInFront(first)) }

        try await voiceGoesTo(first)
        try await voiceGoesTo(other)
        try await voiceShowsASection()
        try await voiceGoesTo(other)

        // The approved two presses keep listening and do not change Mute.
        let hold = app.switches["call-hold"]
        XCTAssertTrue(hold.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(hold)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "label == 'Holding'"), object: app.staticTexts["call-words"], timeout: 10), .completed, app.debugDescription)
        picture("call-holding")
        tapOnPhone(callMute)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "label == 'Held, muted'"), object: app.staticTexts["call-words"], timeout: 10), .completed, app.debugDescription)
        picture("call-held-muted")
        tapOnPhone(hold)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "label == 'Muted'"), object: app.staticTexts["call-words"], timeout: 10), .completed, app.debugDescription)
        tapOnPhone(callMute)
        try await muteAndOpen()
        try await callElsewhere()

        try await callPresses(other)
        try await callAsksTwice()

        // End closes the phone's sound and the voice, and says nothing about it.
        tapOnPhone(app.buttons["call-end"])
        callIsOver()
        XCTAssertFalse(app.staticTexts["call-problem"].exists, "Ending a call is no problem to report")
        try await callReads("The voice is closed") { $0.closed == 1 }
        try await callIsRemembered()

        try await callEndsItself()
        try await callFromKeys()
        try await callFromAnEmptyHome()
        try await callInArabicAtTwiceTheTextSize()
        try await callInterruptsWhileSpeakingAgain()
        try await callHeldWhileLocked()
        try await callBeforeHold()
        try await callWithoutTheMicrophone()
        try await callNotOffered()
    }

    /// INF-15922's approved plan, "one bubble and one line per exchange": the bubble opens with the spoken mark, fills as
    /// the words are written out, keeps the words added after the first part and settles to the whole request, and its line
    /// says Working and then the answer. The request and the answer are on the computer's record by then, and add no round.
    private func callTurnFills() async throws {
        _ = try await home("call-takes", body: "turn-1")
        callYou("Said on a call", exactly: true)
        picture("call-turn-heard")
        try await callWrites("Show me the necks", item: "turn-1")
        callYou("Show me the necks")
        try await callWrites("Show me the next.", item: "turn-1", settled: true)
        callYou("Show me the next.")
        _ = try await home("call-ask", body: "Show me the next.")
        callLine("Working")
        _ = try await readPhoneUntil(45, interval: 1, read: { try await self.home("call-held", method: "GET")["held"] as? Int }, until: { $0 == 1 })
        try await callWrites("important card", item: "turn-2", settled: true)
        callYou("Show me the next. important card")
        // Taken as soon as they read as added: words that arrive draw at once, with no fade to wait for.
        picture("call-turn-added")
        _ = try await home("call-finish", body: "Show me the next important card.")
        callYou("Said on a call, Show me the next important card.", exactly: true)
        _ = try await home("call-answer")
        callLine("The next important card is in front of you.", timeout: 45)
        callYou("Said on a call, Show me the next important card.", exactly: true)
        callPicture("call-turn-answered")
    }

    /// The same plan: while words arrive a line keeps its newest in sight, and the voice's words show as they are heard and
    /// stop at the last one played when the captain cuts in.
    private func callVoiceIsCut() async throws {
        let long = "And is there anything about the harbour, the release or the footer that I should look at before lunch today?"
        _ = try await home("call-talk-over")
        try await callWrites(long, item: "turn-3")
        callYou(long)
        try await appearances("call-turn-arriving", showing: app.staticTexts["card-title"])
        try await callWrites(long, item: "turn-3", settled: true)
        let reply = "All calm here. Three tasks are running, two are done since breakfast, and nothing waits on you but the release card."
        _ = try await home("call-say", body: callJSON(["words": reply, "seconds": 8]))
        let line = app.descendants(matching: .any).matching(identifier: "last-turn-reply").firstMatch
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "label BEGINSWITH %@", "All calm here."), object: line, timeout: 10), .completed, app.debugDescription)
        _ = try await home("call-talk-over")
        // The words stand still once the phone heard of the cut: two looks a second apart read the same.
        var before: String?
        let cut = try await readPhoneUntil(10, interval: 1, read: { line.label }, until: { now in
            defer { before = now }
            return now == before
        })
        XCTAssertTrue(reply.hasPrefix(cut) && cut.count < reply.count, "The line stops where the captain cut in: \(cut)")
        try await appearances("call-live", showing: app.staticTexts["card-title"])
    }

    /// The plan's rule 9: "the pressed button's row sits under the bubble that asked for it", in the one round a card up leaves.
    private func callPresses(_ card: String) async throws {
        try await callWrites("Use it, please.", item: "turn-4", settled: true)
        callYou("Use it, please.")
        _ = try await home("call-press", body: "ok")
        let row = app.descendants(matching: .any).matching(identifier: "last-turn-press-card").firstMatch
        XCTAssertTrue(row.waitForPresence(timeout: 20), app.debugDescription)
        XCTAssertTrue(row.label.contains(card), row.label)
        XCTAssertTrue(app.descendants(matching: .any).matching(identifier: "last-turn-press-you").firstMatch.label.contains("Use it"), app.debugDescription)
        callYou("Use it, please.")
        callPicture("call-turn-press")
    }

    /// Two requests said before the first was answered stand in one bubble, which becomes the recorded message as it is.
    private func callAsksTwice() async throws {
        // Words said while the pressed turn is open join its bubble, and only the home knows when it closed.
        let open = try await readPhoneUntil(20, interval: 1, read: { try await self.home("call-state", method: "GET")["turnOpen"] as? Bool }, until: { $0 == false })
        XCTAssertEqual(open, false, "The pressed turn still takes words")
        try await callWrites("Name it North Harbour", item: "turn-5", settled: true)
        _ = try await home("call-ask", body: "Name it North Harbour")
        callYou("Said on a call, Name it North Harbour", exactly: true)
        _ = try await home("call-ask", body: "and tell the crew")
        callYou("Said on a call, Name it North Harbour and tell the crew", exactly: true)
        _ = try await readPhoneUntil(45, interval: 1, read: { try await self.home("call-held", method: "GET")["held"] as? Int }, until: { $0 == 1 })
        _ = try await home("call-answer")
        callLine("It is North Harbour, and the crew knows.", timeout: 45)
        callPicture("call-spoken-message")
    }

    /// The plan's rule 8: after the call too, on the strip and in the Conversation, a turn's spoken messages are one bubble.
    private func callIsRemembered() async throws {
        let focused = focusBoxForLastTurn()
        callYou("Said on a call, Name it North Harbour and tell the crew", exactly: true)
        callLine("It is North Harbour, and the crew knows.")
        tapOnPhone(app.buttons["last-turn-reply"])
        let bubbles = app.staticTexts.matching(identifier: "conversation-you")
        func bubble(_ words: String) -> XCUIElement { bubbles.matching(NSPredicate(format: "label == %@", words)).firstMatch }
        XCTAssertTrue(bubble("Name it North Harbour and tell the crew").waitForPresence(timeout: 20), app.debugDescription)
        picture("call-conversation")
        app.descendants(matching: .any).matching(identifier: "conversation-scroll").firstMatch.swipeDown()
        XCTAssertTrue(bubble("Show me the next important card.").waitForPresence(timeout: 10), app.debugDescription)
        for part in ["Name it North Harbour", "and tell the crew", "Show me the next."] {
            XCTAssertFalse(bubble(part).exists, "\(part) stands beside the one bubble of its turn")
        }
        tapOnPhone(app.buttons["close-conversation"])
        XCTAssertTrue(bubbles.firstMatch.waitForAbsence(timeout: 10), app.debugDescription)
        // iOS may give the box its keyboard back as the sheet leaves.
        if focused, app.keyboards.firstMatch.waitForPresence(timeout: 3) { try await dismissKeyboardForProbe() }
    }

    /// "A phone whose home sends no turn snapshots keeps today's captions": what was heard in the bubble, what is said on the
    /// line, until the recorded round takes their place; words written after the request they became are not drawn again.
    private func callThroughAnOlderHome() async throws {
        try await callWrites("Which card needs me first?", item: "turn-1", settled: true)
        callYou("Said on a call, Which card needs me first?", exactly: true)
        _ = try await home("call-say", body: callJSON(["words": "The harbour card does."]))
        callLine("The harbour card does.")
        callPicture("call-older-home")
        _ = try await home("call-ask", body: "Name it North Harbour")
        // The recorded round took the caption's place, so beside a card it waits for the box's focus.
        let focused = focusBoxForLastTurn()
        callYou("Said on a call, Name it North Harbour", exactly: true, timeout: 30)
        // Words are late only while their request is unanswered; after its answer they are something new.
        _ = try await readPhoneUntil(45, interval: 1, read: { try await self.home("call-held", method: "GET")["held"] as? Int }, until: { $0 == 1 })
        try await callWrites("Name it North Harbour, please", item: "turn-2", settled: true)
        _ = try await callState()
        callYou("Said on a call, Name it North Harbour", exactly: true)
        _ = try await home("call-ask", body: "and tell the crew")
        _ = try await home("call-answer")
        callLine("It is North Harbour, and the crew knows.", timeout: 45)
        if focused { try await dismissKeyboardForProbe() }
    }

    private func callJSON(_ fields: [String: Any]) throws -> String {
        String(decoding: try JSONSerialization.data(withJSONObject: fields), as: UTF8.self)
    }

    /// The provider writes out what the captain said in `item`; until it is `settled` the words may still change.
    private func callWrites(_ words: String, item: String, settled: Bool = false) async throws {
        _ = try await home(settled ? "call-heard" : "call-writes", body: callJSON(["words": words, "item": item]))
    }

    /// The newest round's bubble, by all it says to a screen reader.
    private func callYou(_ words: String, exactly: Bool = false, timeout: TimeInterval = 10) {
        let bubble = app.descendants(matching: .any).matching(identifier: "last-turn-you").firstMatch
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: exactly ? "label == %@" : "label CONTAINS %@", words), object: bubble, timeout: timeout),
                       .completed, "The bubble never read \(words): \(app.debugDescription)")
    }

    /// A picture once the newest bubble holds still: its words read as changed before their cross-fade has drawn them.
    private func callPicture(_ name: String) {
        let bubble = app.descendants(matching: .any).matching(identifier: "last-turn-you").firstMatch
        var last: Data?
        let still = NSPredicate { _, _ in
            let now = bubble.exists ? bubble.screenshot().pngRepresentation : nil
            defer { last = now }
            return now != nil && now == last
        }
        XCTAssertEqual(waitForPhonePredicate(still, object: nil, timeout: 10), .completed, "The bubble never held still for \(name)")
        picture(name)
    }

    /// The first mate's line of the newest round.
    private func callLine(_ words: String, timeout: TimeInterval = 10) {
        let line = app.descendants(matching: .any).matching(identifier: "last-turn-reply").firstMatch
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "label BEGINSWITH %@", words), object: line, timeout: timeout),
                       .completed, "The line never read \(words): \(app.debugDescription)")
    }

    private var callStart: XCUIElement { app.buttons["call-start"] }
    /// Mute reads as a switch, on while the microphone is shut.
    private var callMute: XCUIElement { app.switches["call-mute"] }
    private var callRow: XCUIElement { app.descendants(matching: .any).matching(identifier: "call-row").firstMatch }

    /// The row in the message box counts the call's time, so the voice has answered and the sound is open.
    private func callIsOn() {
        XCTAssertTrue(app.staticTexts["call-time"].waitForPresence(timeout: 20), app.debugDescription)
        XCTAssertTrue(callRow.exists, app.debugDescription)
    }

    /// The phone is connected, so Call is there. Settings reads Live through a short drop, so it does not show this.
    private func callIsOffered() {
        XCTAssertTrue(callStart.waitForPresence(timeout: 30), app.debugDescription)
    }

    private func callIsOver() {
        XCTAssertTrue(callRow.waitForAbsence(timeout: 10), app.debugDescription)
        XCTAssertTrue(callStart.waitForPresence(timeout: 10), "The Call button is back")
    }

    private func callProblem(_ words: String) {
        let line = app.staticTexts["call-problem"]
        XCTAssertTrue(line.waitForPresence(timeout: 35), app.debugDescription)
        XCTAssertEqual(line.label, words)
        XCTAssertTrue(callRow.waitForAbsence(timeout: 10), "A call is still on under \(words)")
    }

    /// Mute sends the voice no more speech until the microphone is opened again.
    private func muteAndOpen() async throws {
        let mute = callMute
        tapOnPhone(mute)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "value == '1'"), object: mute, timeout: 10), .completed, "Mute reads as on")
        XCTAssertEqual(app.staticTexts["call-words"].label, "Muted")
        picture("call-muted")
        let muted = try await mutedPhoneIsStill()
        tapOnPhone(mute)
        try await callReads("The voice hears the phone again") { $0.loud > muted.loud }
    }

    /// A second of silence follows the last speech, then nothing: two looks a second apart read the same count.
    private func mutedPhoneIsStill() async throws -> CallState {
        var before = -1
        try await callReads("A muted phone stops sending") { now in
            defer { before = now.pieces }
            return now.pieces == before
        }
        return try await callState()
    }

    /// Where the message box is out of sight, the chip carries the call.
    private func callElsewhere() async throws {
        tab("Tasks")
        let chip = app.descendants(matching: .any).matching(identifier: "call-chip").firstMatch
        XCTAssertTrue(chip.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertTrue(app.staticTexts["call-time"].exists, "The chip counts the call's time")
        XCTAssertTrue(app.buttons["call-end"].isHittable && callMute.isHittable, "The chip ends and mutes the call")
        try await appearances("call-elsewhere", showing: app.buttons["tab-tasks"])
        tab("Home")
        XCTAssertTrue(chip.waitForAbsence(timeout: 10), "Home's own row stands for the call")
        XCTAssertTrue(callRow.waitForPresence(timeout: 10), app.debugDescription)
    }

    /// Each end the captain did not ask for says so, and closes the voice: the voice's own, with the app in front and out of
    /// sight, and a lost connection.
    private func callEndsItself() async throws {
        _ = try await home("call-without-turns")
        tapOnPhone(callStart)
        callIsOn()
        try await callThroughAnOlderHome()
        _ = try await home("call-with-turns")
        _ = try await home("call-hang-up")
        callProblem("The call dropped.")
        picture("call-dropped")

        tapOnPhone(app.buttons["call-problem-action"])
        callIsOn()
        try await callGoesOnOutOfSight()
        try await callFromTheLockScreen()

        // The voice hangs up while another app is in front, past the background time the leaving brought: the Live Activity
        // goes, the connection stops at the end of the background time the end brought, and the line waits for the captain.
        tapOnPhone(callStart)
        callIsOn()
        leaveTheApp()
        try await callOutlastsTheBackgroundTime()
        _ = try await home("call-hang-up")
        _ = try await home("disconnected", budget: 90)
        lockThePhone()
        XCTAssertTrue(callOnLockScreen.waitForAbsence(timeout: 10), springboard.debugDescription)
        openTheApp()
        callProblem("The call dropped.")
        callIsOffered()
        try await callReads("The voice is closed") { $0.opened == 4 && $0.closed == 4 }

        // The same end with the app back before that stop: the connection stays past the time it was due.
        tapOnPhone(app.buttons["call-problem-action"])
        callIsOn()
        leaveTheApp()
        try await callOutlastsTheBackgroundTime()
        _ = try await home("call-hang-up")
        openTheApp()
        callProblem("The call dropped.")
        let idle = try await home("idle")
        let before = try XCTUnwrap(idle["before"] as? [String: Int]), after = try XCTUnwrap(idle["after"] as? [String: Int])
        XCTAssertEqual(after["connections"], before["connections"], "Coming back keeps the connection")
        callIsOffered()
        try await callReads("The voice is closed") { $0.opened == 5 && $0.closed == 5 }

        // The connection goes while the phone is locked: the Live Activity goes with the call.
        tapOnPhone(app.buttons["call-problem-action"])
        callIsOn()
        lockThePhone()
        XCTAssertTrue(callOnLockScreen.waitForPresence(timeout: 15), springboard.debugDescription)
        _ = try await home("offline")
        XCTAssertTrue(callOnLockScreen.waitForAbsence(timeout: 20), springboard.debugDescription)
        _ = try await home("online")
        openTheApp()
        callProblem("The call dropped.")
        callIsOffered()
        try await callReads("A lost locked phone closes the voice") { $0.opened == 6 && $0.closed == 6 }

        tapOnPhone(app.buttons["call-problem-action"])
        callIsOn()
        _ = try await home("offline")
        callProblem("The call dropped.")
        _ = try await home("online")
        callIsOffered()
        try await callReads("A lost phone closes the voice") { $0.opened == 7 && $0.closed == 7 }

        // The captain's ask of the dropped call's line: "this banner should have a dismiss button, right?"
        tapOnPhone(app.buttons["call-problem-dismiss"])
        XCTAssertTrue(app.staticTexts["call-problem"].waitForAbsence(timeout: 10), "Dismiss takes the line away")
        callIsOver()
        try await callReads("Dismiss calls nobody") { $0.opened == 7 && $0.closed == 7 }
    }

    private var springboard: XCUIApplication { XCUIApplication(bundleIdentifier: "com.apple.springboard") }
    private var callOnLockScreen: XCUIElement { springboard.staticTexts["Call with your first mate"].firstMatch }

    private func leaveTheApp() {
        XCUIDevice.shared.press(.home)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in self.app.state != .runningForeground }, object: nil, timeout: 10), .completed, "Home leaves the app")
    }

    /// Locks the simulator and wakes its Lock Screen. XCTest offers a phone's lock button by no name of its own.
    private func lockThePhone() {
        // iOS drops a Home press that comes while the screen still goes dark, and the phone then stays asleep. It says the
        // screen is dark, 1, in the state of this notification.
        var token: Int32 = 0
        XCTAssertEqual(notify_register_check("com.apple.springboard.hasBlankedScreen", &token), UInt32(NOTIFY_STATUS_OK))
        defer { notify_cancel(token) }
        XCUIDevice.shared.perform(NSSelectorFromString("pressLockButton"))
        let dark = NSPredicate { _, _ in
            var state: UInt64 = 0
            return notify_get_state(token, &state) == NOTIFY_STATUS_OK && state == 1
        }
        XCTAssertEqual(waitForPhonePredicate(dark, object: nil, timeout: 10), .completed, "The screen never went dark")
        XCUIDevice.shared.press(.home)
    }

    private func openTheApp() {
        app.activate()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 20), app.debugDescription)
    }

    /// Fifteen seconds of speech out of sight outlast the app's background time, which this journey ends after ten.
    private func callOutlastsTheBackgroundTime() async throws {
        let left = try await callState()
        try await callReads("The voice hears the phone past the background time") {
            $0.opened == left.opened && $0.closed == left.closed && $0.noCardInFront && $0.loud > left.loud + 150
        }
    }

    /// A call that is on goes on while another app is in front, and meanwhile its voice moves and presses no card
    /// (docs/live-voice/while-locked.md, "No card in front").
    private func callGoesOnOutOfSight() async throws {
        let elsewhere = app.staticTexts["card-title"].label
        let berth = try await home("call-berth-card")
        let front = try XCTUnwrap(berth["title"] as? String)
        try await callReads("The cards list names the new card") { $0.instructions.contains("\"\(front)\"") }
        try await voiceGoesTo(front)
        // The card's own body, once drawn in front, marks it seen: only then is its record at rest.
        let atRest = { (card: NSDictionary) in card["currentUpdateSeen"] as? Bool == true }
        let shown = try await readPhoneUntil(20, interval: 1, read: { try await cardKept(front) }, until: atRest)
        XCTAssertTrue(atRest(shown), "The card in front was never marked seen: \(shown)")
        leaveTheApp()
        try await callReads("No card is in front out of sight") { $0.noCardInFront }
        _ = try await home("call-go-to", body: elsewhere)
        try await callReads("The voice hears why it goes to no card") { $0.pressed.contains("No card is in front") }
        _ = try await home("call-press", body: "ok")
        try await callReads("The voice hears why it presses nothing") {
            $0.pressed == "Nothing happened: no card is in front of the captain. Say so in a few words."
        }
        try await callOutlastsTheBackgroundTime()
        let kept = try await cardKept(front)
        XCTAssertEqual(kept, shown, "The card nobody pressed is as it was")
        picture("call-out-of-sight")
        openTheApp()
        callIsOn()
        XCTAssertFalse(app.staticTexts["call-problem"].exists, "The call never ended")
        XCTAssertEqual(app.staticTexts["card-title"].label, front, "The card in front is the one from before")
        try await callReads("The card in front is told again") {
            $0.opened == 3 && $0.closed == 2 && $0.instructions.contains(cardInFront(front))
        }
    }

    /// The card as the computer keeps it, its answer included.
    private func cardKept(_ title: String) async throws -> NSDictionary {
        let state = try await home("state", method: "GET")
        let cards = try XCTUnwrap(state["cards"] as? [NSDictionary])
        return try XCTUnwrap(cards.first { $0["title"] as? String == title }, "\(cards)")
    }

    /// Hold on a locked phone (docs/live-voice/while-locked.md; docs/live-voice/hold-a-message.md): a thought said in two
    /// stretches with a long pause between them stays one unsent turn until the captain is back and lets go. The phone
    /// speaks a real recording here, since the home's detector takes the steady tone for no speech.
    private func callHeldWhileLocked() async throws {
        app.terminate()
        let recording = try await home("call-speech")
        app.launchEnvironment["INFINITARY_TEST_CALL_SPEECH"] = try XCTUnwrap(recording["folder"] as? String)
        try await launchPhoneApp(app)
        reach("Live", timeout: 20)
        callIsOffered()
        tapOnPhone(callStart)
        callIsOn()
        let hold = app.switches["call-hold"], words = app.staticTexts["call-words"]
        let holding = NSPredicate(format: "label == 'Holding'")
        tapOnPhone(hold)
        XCTAssertEqual(waitForPhonePredicate(holding, object: words, timeout: 10), .completed, app.debugDescription)
        lockThePhone()
        XCTAssertTrue(springboard.staticTexts["Holding"].waitForPresence(timeout: 15), springboard.debugDescription)
        _ = try await home("call-speaks")
        try await callReads("The voice hears the first stretch") { $0.turn.spoken >= 300 }
        let first = try await callState().turn
        // Longer than the longest quiet any voice waits for on a held turn.
        let paused = Date()
        try await callReads("Nothing takes the turn in the pause") { now in
            XCTAssertLessThan(now.turn.quiet, now.turn.wait, "The pause reached the voice: \(now.turn)")
            return Date().timeIntervalSince(paused) > 5
        }
        _ = try await home("call-speaks")
        try await callReads("The voice hears the second stretch in the same turn") { $0.turn.spoken >= first.spoken + 400 }
        openTheApp()
        callIsOn()
        XCTAssertEqual(waitForPhonePredicate(holding, object: words, timeout: 10), .completed, app.debugDescription)
        let back = try await callState().turn
        XCTAssertLessThan(back.quiet, back.wait, "Coming back sends nothing: \(back)")
        tapOnPhone(hold)
        try await callReads("Letting go gives the voice the quiet that takes the turn") {
            $0.turn.spoken >= back.spoken && $0.turn.quiet >= $0.turn.wait
        }
        tapOnPhone(app.buttons["call-end"])
        callIsOver()
        app.launchEnvironment["INFINITARY_TEST_CALL_SPEECH"] = "tone"
    }

    /// The Live Activity (docs/live-voice/while-locked.md): that a call is on and for how long, with Mute and End, on the Lock
    /// Screen.
    private func callFromTheLockScreen() async throws {
        lockThePhone()
        XCTAssertTrue(callOnLockScreen.waitForPresence(timeout: 15), springboard.debugDescription)
        // iOS asks once whether the app may go on showing Live Activities.
        let allow = springboard.buttons["Allow"].firstMatch
        if allow.waitForExistence(timeout: 3) { tapOnPhone(allow) }
        let mute = springboard.descendants(matching: .any).matching(identifier: "call-activity-mute").firstMatch
        tapOnPhone(mute)
        XCTAssertTrue(springboard.staticTexts["Muted"].waitForPresence(timeout: 10), springboard.debugDescription)
        let muted = try await mutedPhoneIsStill()
        picture("call-locked-muted")
        tapOnPhone(mute)
        try await callReads("The voice hears the locked phone again") { $0.loud > muted.loud }
        // By now iOS's own question under it has gone.
        picture("call-locked")
        tapOnPhone(springboard.descendants(matching: .any).matching(identifier: "call-activity-end").firstMatch)
        try await callReads("End on the Lock Screen closes the voice") { $0.opened == 3 && $0.closed == 3 }
        XCTAssertTrue(callOnLockScreen.waitForAbsence(timeout: 10), springboard.debugDescription)
        openTheApp()
        callIsOffered()
        XCTAssertFalse(app.staticTexts["call-problem"].exists, "Ending a call is no problem to report")
    }

    /// A keyboard's keys start, mute and end a call (docs/keyboard.md), with focus in no field, from any tab while one is on.
    private func callFromKeys() async throws {
        try await pressPhoneKey("c", modifiers: [.command, .option], in: app)
        callIsOn()
        tab("Tasks")
        try await pressPhoneKey("h", modifiers: [.control, .shift], in: app)
        XCTAssertTrue(app.staticTexts["Holding"].waitForPresence(timeout: 10), app.debugDescription)
        picture("call-chip-holding")
        try await pressPhoneKey("h", modifiers: [.control, .shift], in: app)
        XCTAssertTrue(app.staticTexts["Holding"].waitForAbsence(timeout: 10), app.debugDescription)
        try await pressPhoneKey("u", modifiers: [.command, .option], in: app)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "value == '1'"), object: callMute, timeout: 10), .completed, app.debugDescription)
        try await pressPhoneKey("c", modifiers: [.command, .option], in: app)
        XCTAssertTrue(app.staticTexts["call-time"].waitForAbsence(timeout: 10), app.debugDescription)
        tab("Home")
        callIsOver()
        try await callReads("The voice is closed") { $0.opened == 8 && $0.closed == 8 }
    }

    /// With no card up the first mate is in sight, and listens for as long as the call is on, as on the desktop.
    private func callFromAnEmptyHome() async throws {
        _ = try await home("character-fixture")
        let character = app.otherElements["phone-character"]
        func reads(_ state: String) {
            XCTAssertEqual(waitForPhonePredicate(NSPredicate(format: "value == %@", state), object: character, timeout: 20), .completed, "The first mate reads \(character.value ?? ""), not \(state)")
        }
        reads("idle")
        tapOnPhone(callStart)
        callIsOn()
        reads("listening")
        try await callWrites("Never mind", item: "turn-1", settled: true)
        callYou("Never mind")
        try await appearances("call-home", showing: app.buttons["call-end"])
        tapOnPhone(app.buttons["call-end"])
        callIsOver()
        // The plan's rules 8 and 10: words no request took are on no record, so they stay to be read and then go.
        callYou("Never mind")
        let bubble = app.descendants(matching: .any).matching(identifier: "last-turn-you").firstMatch
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in !bubble.exists || !bubble.label.contains("Never mind") }, object: nil, timeout: 30),
                       .completed, app.debugDescription)
        reads("idle")
        try await callReads("The voice is closed") { $0.opened == 9 && $0.closed == 9 }
    }

    /// The same plan's line in a language read from the right and at iOS's Larger Text, whose body is 33 points against
    /// the usual 17: the words' newest end stays in sight at the left, over a start that fades at the right.
    private func callInArabicAtTwiceTheTextSize() async throws {
        try await relaunch(["-AppleLanguages", "(ar)", "-AppleLocale", "ar",
                            "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityL"])
        XCTAssertTrue(callStart.waitForPresence(timeout: 30), app.debugDescription)
        tapOnPhone(callStart)
        callIsOn()
        let long = "وهل هناك أي شيء عن الميناء أو الإصدار أو التذييل يجب أن أنظر إليه قبل الغداء اليوم؟"
        try await callWrites(long, item: "turn-1")
        callYou(long)
        try await appearances("call-turn-arabic-large-arriving", showing: app.buttons["call-end"])
        try await callWrites(long, item: "turn-1", settled: true)
        // Words no request took settle once their call ends.
        tapOnPhone(app.buttons["call-end"])
        callIsOver()
        callYou(long)
        callPicture("call-turn-arabic-large-settled")
        try await callReads("The voice is closed") { $0.opened == 10 && $0.closed == 10 }
        try await relaunch(englishPhone)
    }

    /// Words said after a pause, while the first mate still works on the last request, open an exchange with nothing of the
    /// first mate's in it yet, and only the newest exchange carries the button: it says Working… and its cross interrupts
    /// (docs/live-voice/the-words.md, "On the phones").
    /// Data: the test home's mock first mate, which never answers these words the first time (`hangsOnce`).
    private func callInterruptsWhileSpeakingAgain() async throws {
        let asked = "What is left on the release branch?", again = "And one more thing"
        tapOnPhone(callStart)
        callIsOn()
        try await callWrites(asked, item: "turn-1", settled: true)
        _ = try await home("call-ask", body: asked)
        callYou("Said on a call, \(asked)", exactly: true)
        let interrupt = app.buttons["interrupt-first-mate"]
        XCTAssertTrue(interrupt.waitForPresence(timeout: 15), "A spoken request's turn offers Interrupt: \(app.debugDescription)")
        // The pause ends the exchange; its request is still open.
        let open = try await readPhoneUntil(20, interval: 1, read: { try await self.home("call-state", method: "GET")["turnOpen"] as? Bool }, until: { $0 == false })
        XCTAssertEqual(open, false, "The request's exchange still takes words")
        try await callWrites(again, item: "turn-2", settled: true)
        callYou("Said on a call, \(again)", exactly: true)
        callPicture("call-speaking-again")
        callLine("Working")
        XCTAssertTrue(interrupt.waitForPresence(timeout: 10), "The newest exchange offers Interrupt: \(app.debugDescription)")
        // The mark turns, so the tap waits on the words beside it instead.
        waitForSteadyTarget(app.descendants(matching: .any).matching(identifier: "last-turn-reply").firstMatch)
        tapOnPhone(interrupt, orbiting: true)
        XCTAssertTrue(app.buttons["try-again"].waitForPresence(timeout: 15), "The interrupted request offers Try again: \(app.debugDescription)")
        XCTAssertTrue(interrupt.waitForAbsence(timeout: 10), "The button leaves with its turn")
        callIsOn()
        callYou("Said on a call, \(again)", exactly: true)
        picture("call-interrupted")
        tapOnPhone(app.buttons["call-end"])
        callIsOver()
    }

    /// A home that offers calls but not Hold keeps the ordinary row and chip, even with a capable voice.
    private func callBeforeHold() async throws {
        app.terminate()
        let opened = try await callState().opened
        _ = try await home("call-before-hold")
        try await launchPhoneApp(app)
        reach("Live", timeout: 20)
        callIsOffered()
        tapOnPhone(callStart)
        callIsOn()
        XCTAssertFalse(app.switches["call-hold"].exists, app.debugDescription)
        picture("call-row-before-hold")
        tab("Tasks")
        XCTAssertTrue(callMute.waitForPresence(timeout: 10), app.debugDescription)
        XCTAssertFalse(app.switches["call-hold"].exists, app.debugDescription)
        picture("call-chip-before-hold")
        tapOnPhone(app.buttons["call-end"])
        tab("Home")
        callIsOver()
        try await callReads("The voice is closed") { $0.opened == opened + 1 && $0.closed == $0.opened }
    }

    /// A phone that keeps its microphone shut opens no call.
    private func callWithoutTheMicrophone() async throws {
        app.terminate()
        let opened = try await callState().opened
        app.launchEnvironment["INFINITARY_TEST_CALL_REFUSED"] = "1"
        try await launchPhoneApp(app)
        reach("Live", timeout: 20)
        XCTAssertTrue(callStart.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(callStart)
        callProblem("Infinitary can’t use the microphone. Allow Microphone for Infinitary in Settings.")
        XCTAssertEqual(app.buttons["call-problem-action"].label, "Open Settings")
        picture("call-no-microphone")
        let state = try await callState()
        XCTAssertEqual(state.opened, opened, "No call reached the voice")
    }

    /// Send turning on for words in the box shows the phone takes changes by now, so Call is not missing only because the
    /// phone is still dialing. Call takes Send's place in an empty box, so Send standing there shows no call is offered.
    private func noCallInTheBox(_ computer: String) {
        let input = app.textFields["message-box"], send = app.buttons["send-message"], words = "Hi"
        focusForPhoneTyping(input, in: app); input.typeText(words)
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in send.exists && send.isEnabled }, object: nil, timeout: 20), .completed, app.debugDescription)
        input.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: words.count))
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in send.exists && !send.isEnabled }, object: nil, timeout: 10), .completed, "\(computer) offers none once it takes changes")
        XCTAssertFalse(callStart.exists, "\(computer) offers none once it takes changes")
    }

    /// A computer from before calls, and one that only lets this phone read, offer no call; a computer that takes changes
    /// again offers it again. A phone that is still redialing offers no call either, so each step first waits for what only
    /// that computer's own welcome brings: Send turning on for words in the box, and the line for a phone that only reads.
    private func callNotOffered() async throws {
        _ = try await home("carried-older-home")
        XCTAssertTrue(callStart.waitForAbsence(timeout: 20), "A computer from before calls offers none")
        noCallInTheBox("A computer from before calls")
        try await dismissKeyboardForProbe()
        _ = try await home("read-only")
        let reading = "Your first mate still hears your messages. Buttons come back once Infinitary on this phone is updated."
        XCTAssertEqual(waitForPhonePredicate(NSPredicate { _, _ in self.app.staticTexts[reading].exists }, object: nil, timeout: 20), .completed, app.debugDescription)
        XCTAssertFalse(callStart.exists, "Reading only, the phone offers no call")
        picture("call-read-only")
        _ = try await home("within-floor")
        callIsOffered()
    }

    /// SCR-2865's approved plan, part voice-picks-card: the card the voice picks from the cards list comes to the front of
    /// the phone with no touch, and the voice hears which card that is.
    private func voiceGoesTo(_ title: String) async throws {
        _ = try await home("call-go-to", body: title)
        XCTAssertTrue(cardHeading(title).waitForPresence(timeout: 10), "The voice's go-to never brought \(title) forward: \(app.debugDescription)")
        try await callReads("The voice hears that \(title) came to the front") {
            $0.pressed.contains("The card in front now: \"\(title)\"") && $0.instructions.contains(cardInFront(title))
        }
    }

    /// INF-16689's approved plan, part section-moves-phones, from the ask to "scroll more precisely to a specific section of
    /// a card": the storage format, inside a closed fold in another closed fold far down the card, comes to the top of the
    /// card with no touch, both folds open, and the voice hears that the words it named are lit there. The same words also
    /// open the card, outside every section, so a card that went to the first match would still show its start.
    private func voiceShowsASection() async throws {
        let shown = try await home("call-plan-card")
        let plan = try XCTUnwrap(shown["title"] as? String)
        try await callReads("The cards list names the plan") { $0.instructions.contains("\"\(plan)\"") }
        try await voiceGoesTo(plan)
        waitForShownBodyRevealed()
        let rows = app.webViews.staticTexts["One row per marker, kept beside the chapter it stands in."].firstMatch
        XCTAssertFalse(rows.exists && rows.isHittable, "The storage format starts folded away\n\(app.debugDescription)")
        try await callReads("The voice reads the plan by section") { $0.instructions.contains("folded section \"Storage format\"") }
        try await storageFormatComesUp(rows)
        try await appearances("call-section", showing: app.buttons["call-end"])

        // With another tab open no card is in front: a minus puts nothing aside, and the voice goes to the card, which brings
        // Home forward and closes a task's record over it, before it shows the section ("With another tab open on a phone",
        // docs/live-voice/sections.md).
        tab("Tasks")
        try await callReads("The voice hears that no card is in front") { !$0.instructions.contains(cardInFront(plan)) }
        _ = try await home("call-minimize")
        try await callReads("A minus from Tasks is refused") { $0.pressed.contains("No card is in front") }
        XCTAssertTrue(app.buttons["tab-tasks"].isSelected, "A refused move leaves Tasks open")
        tapOnPhone(app.buttons["group-backlog"])
        let row = app.buttons["task-phone-fixture"]
        XCTAssertTrue(row.waitForPresence(timeout: 10), app.debugDescription)
        tapOnPhone(row)
        let record = app.buttons["close-record"]
        XCTAssertTrue(record.waitForPresence(timeout: 10), app.debugDescription)
        try await voiceGoesTo(plan)
        XCTAssertTrue(record.waitForAbsence(timeout: 10), "The task's record still covers the card\n\(app.debugDescription)")
        try await storageFormatComesUp(rows)

        // In this fork Settings is no sheet over the plan but a card of the phone's own (docs/ios.md, "Settings on Home"), so
        // with it in front no card is: a turn is refused, and the voice goes to the plan before it shows the section.
        tapOnPhone(settingsButton)
        let settings = app.buttons["close-phone-settings"]
        XCTAssertTrue(settings.waitForPresence(timeout: 10), app.debugDescription)
        try await callReads("The voice hears that Settings is no card in front") { !$0.instructions.contains(cardInFront(plan)) }
        _ = try await home("call-thread")
        try await callReads("A turn of Settings is refused") { $0.pressed.contains("No card is in front") }
        XCTAssertTrue(settings.exists, "A refused move leaves Settings in front")
        try await voiceGoesTo(plan)
        XCTAssertTrue(settings.waitForAbsence(timeout: 10), "Settings is still in front of the plan\n\(app.debugDescription)")
        // Settings can stand where the plan is no neighbour, so the row lets the plan's page go and loads it anew, which can
        // take longer than the voice's section waits.
        waitForShownBodyRevealed()
        try await storageFormatComesUp(rows)
        // The later steps count Home's cards, so Settings leaves the row.
        openSettingsList()
        closeComputerDetails()
    }

    private func storageFormatComesUp(_ rows: XCUIElement) async throws {
        _ = try await home("call-show-section", body: "Storage format")
        try await callReads("The voice hears the section is in view with its words lit") {
            $0.pressed.contains("the section \"Storage format\" of the card in front is in view. The words you named are lit there.")
        }
        XCTAssertTrue(rows.waitForPresence(timeout: 10) && rows.isHittable, "The storage format never came into view\n\(app.debugDescription)")
        let top = app.webViews.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "Storage format")).firstMatch
        XCTAssertLessThan(top.frame.minY, app.frame.midY, "The section stands at the top of the card, not at its foot")
    }

    private struct CallState {
        let opened: Int, closed: Int, pieces: Int, loud: Int
        let instructions: String, pressed: String
        /// What the newest session holds of the captain's turn, in ms (`turnAt`, tests/helpers/phoneCall.ts).
        let turn: (spoken: Int, quiet: Int, wait: Int)
        /// `cardInstructions` with no card note (`src/core/prompts/liveVoiceCall.ts`).
        var noCardInFront: Bool { instructions.contains("No card is in front of the captain right now.") }
    }

    private func callState() async throws -> CallState {
        let state = try await home("call-state", method: "GET")
        func count(_ key: String) throws -> Int { try XCTUnwrap(state[key] as? Int, "\(state)") }
        let turn = try XCTUnwrap(state["turn"] as? [String: Int], "\(state)")
        return CallState(opened: try count("opened"), closed: try count("closed"), pieces: try count("pieces"), loud: try count("loud"),
                         instructions: try XCTUnwrap(state["instructions"] as? String),
                         pressed: try XCTUnwrap(state["pressed"] as? String),
                         turn: (spoken: turn["spoken"] ?? 0, quiet: turn["quiet"] ?? 0, wait: turn["wait"] ?? 0))
    }

    /// Reads the computer's side of the call once a second until it holds.
    private func callReads(_ what: String, _ holds: (CallState) -> Bool) async throws {
        let state = try await readPhoneUntil(20, interval: 1, read: { try await callState() }, until: holds)
        XCTAssertTrue(holds(state), "\(what): \(state)")
    }
}

/**
 * The card note's own title line (`cardNoteText` in `src/core/prompts/liveVoiceCall.ts`): the call also gets the cards
 * list, which names every open card, so a title alone in the instructions no longer says which card is in front.
 */
private func cardInFront(_ title: String) -> String { "Title: \"\(title)\"" }
