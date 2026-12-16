import Foundation

/// An administrator step's Run with password, typed on the phone (docs/required-actions.md, "Run with password";
/// docs/ios.md, "Typing an administrator step's password"). The step's card carries the button as a host effect
/// whose argument names the task, the step's generation, a one-time pass and the Mac and Linux computers that can take
/// the password, as the Mac reads it (`stepPasswordPress`). The phone draws one masked field, labelled with the
/// computer's name, and sends what was typed with that pass in its own request, never as a card choice, so the
/// password reaches no card answer, thread line or task record.
public struct PhoneStepPassword: Equatable, Sendable {
    public struct Computer: Equatable, Sendable, Identifiable {
        public let id: String
        public let name: String
    }

    /// The Run with password button's id: the field's own press.
    public let actionId: String
    public let task: String
    public let generation: Int
    /// The one-time pass this card was drawn with, spent by the run it starts.
    public let pass: String
    public let computers: [Computer]

    /// The longest password the home takes, in characters (`STEP_PASSWORD_MAX`).
    public static let longest = 1_024
    /// The host operation the button carries (`PASSWORD_STEP_OP`).
    static let op = "run-step-password"

    /// The press an Infinitary card carries, or nil: only a card the first mate raised whose button names the step as the
    /// Mac reads it.
    public static func of(_ card: PhoneCard) -> PhoneStepPassword? {
        guard card.author == "firstmate" else { return nil }
        for action in card.actions where isPress(action) {
            guard let id = action["id"].text, let arg = action["effect"]["arg"].text,
                  let data = arg.data(using: .utf8), let offer = try? JSONDecoder().decode(PhoneJSON.self, from: data),
                  let task = offer["task"].text, let generation = offer["generation"].numeric, let pass = offer["pass"].text
            else { return nil }
            let computers = offer["computers"].list.compactMap { entry -> Computer? in
                guard let id = entry["id"].text, let name = entry["name"].text else { return nil }
                return Computer(id: id, name: name)
            }
            return computers.isEmpty ? nil
                : PhoneStepPassword(actionId: id, task: task, generation: Int(generation), pass: pass, computers: computers)
        }
        return nil
    }

    /// Whether this button is a step's Run with password, whose press sends the typed password, never a card choice.
    public static func isPress(_ action: PhoneJSON) -> Bool {
        action["effect"]["kind"].text == "host" && action["effect"]["op"].text == op
    }

    /// What was typed, as the Mac reads it: a pasted password may end in a line break, which sudo would read as its end
    /// anyway; one with a break inside would leave the rest on sudo's input.
    public enum Typed: Equatable, Sendable {
        case nothing, oneLine(String), severalLines
    }

    public static func typed(_ text: String) -> Typed {
        var password = Substring(text)
        while let last = password.last, last == "\r" || last == "\n" || last == "\r\n" { password = password.dropLast() }
        if password.isEmpty { return .nothing }
        if password.contains(where: \.isNewline) { return .severalLines }
        return .oneLine(String(password))
    }

    /// The words saying a password is one line, which the field shows where it sends nothing.
    public static var oneLineWords: String { PhoneMessages.cardRequiredActionPasswordOneLine() }

    /// The result of one press, in the words the phone shows beside the buttons.
    public enum Outcome: Equatable, Sendable {
        case started, refused(String)
    }

    /// Sends the password with the pass in its own request. The home runs the command on that computer, which takes
    /// the card down; a run it cannot start (an older computer, a changed step, a run already out) leaves the card up
    /// and says why. Nothing here keeps the password after the call.
    @MainActor public func run(_ password: String, on computer: String, home: some SecretsKeeping) async throws -> Outcome {
        let input: [String: Any] = ["task": task, "generation": generation, "pass": pass, "computer": computer, "password": password]
        let answer = try await home.request(.stepPassword, args: [input], as: PhoneStepStarted.self)
        return answer.started ? .started : .refused(answer.words ?? PhoneMessages.cardRequiredActionPasswordChanged())
    }
}

/// The home's answer to Run with password (`inf:cards:step-password`): whether the run started, else the words why not.
struct PhoneStepStarted: Decodable, Sendable { let started: Bool; let words: String? }
