import Foundation
import Testing
@testable import InfinitaryKit

/// INF-197's approved plan, part admin-password-iphone: the phone reads an administrator step's Run with password off the
/// first mate's card, as the Mac's `stepPasswordPress` does (src/shared/terminalStep.ts), and sends what was typed with
/// the card's one-time pass in its own request, never as a card choice. The card is shaped as `requiredActionCard`
/// raises it (src/core/orchestrator/requiredActionCard.ts); the home stand-in answers as `runWithPassword` does.
@MainActor struct PhoneStepPasswordTests {
    @MainActor final class Home: SecretsKeeping {
        private(set) var sent: [(channel: PhoneRequest, input: [String: Any])] = []
        var answer: [String: Any] = ["started": true]
        let computerName = "Studio"

        func request<T: Decodable & Sendable>(_ channel: PhoneRequest, args: [Any], as: T.Type) async throws -> T {
            sent.append((channel, try #require(args.first as? [String: Any])))
            return try JSONDecoder().decode(T.self, from: JSONSerialization.data(withJSONObject: answer))
        }
    }

    static let offer = #"{"task":"task-1","generation":2,"pass":"pass-9","computers":[{"id":"dev-1","name":"Build box"},{"id":"this-mac","name":"Studio"}]}"#

    static func card(author: String = "firstmate", offer: String = offer, isDefault: Bool = true) throws -> PhoneCard {
        try PhoneCard(.object([
            "id": .string("card-fm-required-action-task-1"), "title": .string("Finish setting up Xcode"), "author": .string(author),
            "body": .string("<p>Run it.</p>"),
            "actions": .array([
                .object(["id": .string("defer"), "label": .string("Not now"), "variant": .string("secondary")]),
                .object(["id": .string("failed"), "label": .string("It failed"), "variant": .string("secondary")]),
                .object(["id": .string("run-with-password"), "label": .string("Run with password"), "variant": .string("primary"),
                         "default": .bool(isDefault),
                         "effect": .object(["kind": .string("host"), "op": .string("run-step-password"), "arg": .string(offer)])]),
            ]),
        ]))
    }

    @Test func readsTheStepAndItsComputersOffTheButton() throws {
        let press = try #require(PhoneStepPassword.of(try Self.card()))
        #expect(press.actionId == "run-with-password")
        #expect(press.task == "task-1")
        #expect(press.generation == 2)
        #expect(press.pass == "pass-9")
        #expect(press.computers.map(\.id) == ["dev-1", "this-mac"])
        #expect(press.computers.map(\.name) == ["Build box", "Studio"])
    }

    /// An agent's own card cannot make the phone draw a password field.
    @Test func anAgentsCardAsksForNoPassword() throws {
        #expect(PhoneStepPassword.of(try Self.card(author: "crewmate")) == nil)
        #expect(PhoneStepPassword.of(try Self.card(author: "host")) == nil)
    }

    @Test func aButtonThatNamesNoComputerDrawsNoField() throws {
        #expect(PhoneStepPassword.of(try Self.card(offer: #"{"task":"t","generation":1,"pass":"p","computers":[]}"#)) == nil)
        #expect(PhoneStepPassword.of(try Self.card(offer: "not json")) == nil)
    }

    @Test func onlyTheStepsOwnButtonIsAPasswordPress() throws {
        let card = try Self.card()
        #expect(card.actions.map(PhoneStepPassword.isPress) == [false, false, true])
    }

    @Test func runSendsThePasswordWithThePassInItsOwnRequest() async throws {
        let press = try #require(PhoneStepPassword.of(try Self.card()))
        let home = Home()
        let outcome = try await press.run("letmein", on: "dev-1", home: home)
        #expect(outcome == .started)
        #expect(home.sent.count == 1)
        #expect(home.sent.first?.channel == .stepPassword)
        let input = try #require(home.sent.first?.input)
        #expect(Set(input.keys) == ["task", "generation", "pass", "computer", "password"])
        #expect(input["task"] as? String == "task-1")
        #expect(input["generation"] as? Int == 2)
        #expect(input["pass"] as? String == "pass-9")
        #expect(input["computer"] as? String == "dev-1")
        #expect(input["password"] as? String == "letmein")
    }

    @Test func aRunTheHomeRefusesSaysWhy() async throws {
        let press = try #require(PhoneStepPassword.of(try Self.card()))
        let home = Home()
        home.answer = ["started": false, "words": "Build box runs an older Infinitary that cannot take a password."]
        let outcome = try await press.run("letmein", on: "dev-1", home: home)
        #expect(outcome == .refused("Build box runs an older Infinitary that cannot take a password."))
    }

    @Test func aRefusalWithNoWordsSaysTheStepChanged() async throws {
        let press = try #require(PhoneStepPassword.of(try Self.card()))
        let home = Home()
        home.answer = ["started": false]
        let outcome = try await press.run("letmein", on: "dev-1", home: home)
        #expect(outcome == .refused(PhoneMessages.cardRequiredActionPasswordChanged()))
    }

    @Test func aPastedLineBreakEndsThePasswordAndOneInsideIsRefused() {
        #expect(PhoneStepPassword.typed("hunter2\n") == .oneLine("hunter2"))
        #expect(PhoneStepPassword.typed("hunter2\r\n") == .oneLine("hunter2"))
        #expect(PhoneStepPassword.typed("") == .nothing)
        #expect(PhoneStepPassword.typed("\n") == .nothing)
        #expect(PhoneStepPassword.typed("two\nlines") == .severalLines)
        #expect(PhoneStepPassword.typed(" spaced ") == .oneLine(" spaced "))
    }

    /// The throw that decides never presses it: the password is typed, so only a tap on its button sends it.
    @Test func noThrowPressesTheButton() throws {
        let card = try Self.card()
        let outcome = PhoneSwipeDecision.resolve(card, side: .towardMain, state: PhoneSwipeCardState())
        #expect(outcome == .resist(.takesATap))
    }

    /// A manual-completion administrator step raises the button without the default (requiredActionCard.ts), so the menu
    /// of the face offers it among the others; the thread's foot leaves it to the face.
    @Test func theThreadsFootLeavesTheButtonToTheFace() throws {
        let card = try Self.card(isDefault: false)
        func menu(showsBack: Bool) throws -> [String] {
            let outcome = PhoneSwipeDecision.resolve(card, side: .towardOther, state: PhoneSwipeCardState(showsBack: showsBack))
            guard case .openMenu(let rows) = outcome else { Issue.record("expected the menu, got \(outcome)"); return [] }
            return rows.map(\.id)
        }
        #expect(try menu(showsBack: false).contains("run-with-password"))
        #expect(try menu(showsBack: true) == ["defer", "failed"])
    }

    @Test func thePhoneListsTheChangeInItsHello() {
        #expect(ReadOnlySession.helloChanges.contains("administrator-step"))
    }
}
