import InfinitaryKit
import SwiftUI

/// The advocate's mark on the footer button it guesses (docs/card-authoring.md, "The advocate's mark"), as the Mac's
/// `AdvocateButtonMark` draws it: a dot when sure, a ring when not, and the percent only where the card's body has none.
/// It lies over the button's corner, takes no touch and moves nothing; the button's own value reads it out.
struct PhoneAdvocateButtonMark: View {
    let mark: PhoneAdvocateMark
    /// Whether it carries the card's percent (`PhoneCardPane.advocateCounted`).
    let counted: Bool
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        HStack(spacing: 5) {
            Circle().strokeBorder(lineWidth: 2).background { if !mark.notSure { Circle() } }.frame(width: 8, height: 8)
            if counted { Text(verbatim: "\(mark.percent)%").font(PhoneFont.label.monospacedDigit().weight(.medium)) }
        }
        .foregroundStyle(Self.color(dark: scheme == .dark))
        .padding(.horizontal, counted ? 6 : 4).frame(minHeight: 16)
        .background(PhoneTheme.surface, in: Capsule())
        .overlay { Capsule().strokeBorder(PhoneTheme.line) }
        .fixedSize()
        // Eight points over the drawn edge, which is the gap to a row of buttons above it.
        .padding(.top, (44 - PhoneChoiceRow.drawnHeight) / 2 - 8).padding(.trailing, -8)
        .allowsHitTesting(false).accessibilityHidden(true)
    }

    static func color(dark: Bool) -> Color {
        let value = dark ? PhoneContract.advocateDark : PhoneContract.advocateLight
        return Color(red: Double(value >> 16 & 0xFF) / 255, green: Double(value >> 8 & 0xFF) / 255, blue: Double(value & 0xFF) / 255)
    }
}

extension PhoneCardPane {
    /// The advocate's guess for exactly this version of the card, when it is this footer button.
    func advocateMark(on action: PhoneJSON) -> PhoneAdvocateMark? {
        guard let mark = session.advocateGuess?.mark(for: card), let id = action["id"].text, mark.action == id else { return nil }
        return mark
    }

    /// Whether a guessed button carries the card's percent: it does when no mark in the body does, as the body said of the
    /// mark it was last handed. Until the body says, a mark with guessed options counts on them.
    func advocateCounted(_ mark: PhoneAdvocateMark) -> Bool { host.advocateInBody.map { !$0 } ?? mark.fields.isEmpty }
}

/// Appearance's Advocate's guess: the one switch every window and phone shares, saved on the computer, so it shows only
/// while that computer offers it. Tab reaches it; Return or Space turns it.
struct PhoneAdvocateGuessRow: View {
    let session: ReadOnlySession
    /// What was asked for, shown until the computer answers.
    @State private var asked: Bool?
    @State private var failed = false
    @FocusState private var focused: Bool

    private var on: Bool { asked ?? session.advocateGuess?.isOn ?? false }

    var body: some View {
        VStack(alignment: .leading, spacing: PhoneTheme.space2) {
            HStack(spacing: PhoneTheme.space3) {
                HStack(spacing: PhoneTheme.space2) {
                    Text(PhoneMessages.settingsAppearanceAdvocateGuess()).font(PhoneFont.headline)
                    PhoneMark(words: PhoneMessages.settingsForkBadge()).accessibilityIdentifier("phone-advocate-guess-fork")
                }
                Spacer(minLength: 0)
                Toggle(PhoneMessages.settingsAppearanceAdvocateGuess(), isOn: Binding(get: { on }, set: { save($0) }))
                    .labelsHidden().tint(PhoneTheme.accent).disabled(!session.canChange || asked != nil)
                    .focusable().focused($focused)
                    .onKeyPress(.return) { save(!on); return .handled }
                    .onKeyPress(.space) { save(!on); return .handled }
                    .overlay { if focused { Capsule().strokeBorder(PhoneTheme.accent, lineWidth: 1.5).padding(-3) } }
                    .accessibilityIdentifier("phone-advocate-guess")
            }
            Text(PhoneMessages.settingsAppearanceAdvocateGuessDescription())
                .font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary).fixedSize(horizontal: false, vertical: true)
            if failed {
                Text(PhoneMessages.settingsSaveFailed()).font(PhoneFont.callout).foregroundStyle(PhoneTheme.warning)
                    .accessibilityIdentifier("phone-advocate-guess-failed")
            }
        }
        .padding(.top, PhoneTheme.space3)
    }

    private func save(_ on: Bool) {
        guard session.canChange, asked == nil else { return }
        asked = on; failed = false
        Task {
            do { try await session.setAdvocateGuess(on) } catch { failed = true }
            asked = nil
        }
    }
}
