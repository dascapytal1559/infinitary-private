import Foundation

/// The choice the captain's advocate expects, for one exact version of a card (docs/card-authoring.md, "The advocate's
/// mark"). It is only drawn: nothing here picks, fills in or sends a choice.
public struct PhoneAdvocateMark: Equatable, Sendable {
    public let card: String, offer: String
    public let percent: Int
    public let notSure: Bool
    /// The guessed values in the body, one row for each, as the computer sent them.
    public let fields: [PhoneJSON]
    /// The guessed footer button.
    public let action: String?

    init?(_ value: PhoneJSON) {
        guard let card = value["cardId"].text, let offer = value["offerId"].text, let percent = value["percent"].numeric else { return nil }
        self.card = card; self.offer = offer; self.percent = Int(percent)
        notSure = value["notSure"].flag; fields = value["fields"].list; action = value["action"].text
    }

    /// What a mark reads out; the percent only where the mark shows it.
    public func words(counted: Bool) -> String {
        guard counted else { return notSure ? PhoneMessages.cardAdvocateMarkNotSure() : PhoneMessages.cardAdvocateMark() }
        return notSure ? PhoneMessages.cardAdvocateMarkNotSurePercent(percent: String(percent))
            : PhoneMessages.cardAdvocateMarkPercent(percent: String(percent))
    }
}

/// The computer's Advocate's guess switch and, while it is on, its marks.
public struct PhoneAdvocateGuess: Equatable, Sendable {
    public let isOn: Bool
    public let marks: [PhoneAdvocateMark]

    init(_ value: PhoneJSON) {
        isOn = value["on"].flag
        marks = isOn ? value["marks"].list.compactMap(PhoneAdvocateMark.init) : []
    }

    /// The mark for exactly this version of the card, live or past; the last stands when a version has two.
    public func mark(for card: PhoneCard) -> PhoneAdvocateMark? {
        guard let offer = card.value["offerId"].text else { return nil }
        return marks.last { $0.card == card.id && $0.offer == offer }
    }

    /// What the card's body draws, in the shape the Mac hands its own (`FrameAdvocate`, src/shared/plugins/bridge.ts).
    public func frameValue(for card: PhoneCard) -> PhoneJSON {
        guard let mark = mark(for: card), !mark.fields.isEmpty else { return .object(["on": .bool(isOn), "mark": .null]) }
        return .object(["on": .bool(isOn), "mark": .object([
            "fields": .array(mark.fields), "percent": .number(Double(mark.percent)), "notSure": .bool(mark.notSure),
            "say": .string(mark.words(counted: true)), "sayAlone": .string(mark.words(counted: false))
        ])])
    }
}

extension ReadOnlySession {
    /// Whether the computer offers the switch, so the phone's Appearance shows it.
    public var homeGuesses: Bool { advocateGuess != nil }

    /// Reads the switch and its marks each time the computer comes in reach; the push carries each later change.
    func readAdvocateGuess() {
        guard homeSendsGuess, contact == "in-reach" else { return }
        let asked = advocateHeard
        Task { [weak self] in
            guard let value = try? await self?.request(.advocateGuess, as: PhoneJSON.self), let self, self.advocateHeard == asked else { return }
            self.heardAdvocateGuess(value)
        }
    }

    /// Counts what the computer last said, so a read answered after a push never puts the older marks back.
    func heardAdvocateGuess(_ value: PhoneJSON) {
        advocateHeard += 1
        let guess = PhoneAdvocateGuess(value)
        if guess != advocateGuess { advocateGuess = guess }
    }

    func takeAdvocateGuess(from frame: [String: Any]) {
        guard homeSendsGuess, frame["channel"] as? String == PhoneContract.advocateGuessPush, let payload = frame["payload"],
              let value = try? PhoneJSON.read(payload) else { return }
        heardAdvocateGuess(value)
    }

    /// Saves the one switch every window and phone shares; the computer's answer is what stands.
    public func setAdvocateGuess(_ on: Bool) async throws {
        guard homeGuesses, canChange else { throw PhoneError.unavailable }
        heardAdvocateGuess(try await request(.advocateGuessSet, args: [on], as: PhoneJSON.self))
    }
}
