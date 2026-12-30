import InfinitaryKit
import SwiftUI

/// The moon in a card's head, just before its minus, as the Mac's `DoNotDisturbToggle` (docs/ios.md, "Do not disturb"):
/// it leaves the card and the first mate's message box alone on the screen. `keys` is whether this head's card is the
/// one shown on its face, which Shift-Command-D and Escape reach.
struct PhoneCardQuietButton: View {
    let keys: Bool
    @Environment(PhoneMessageContext.self) private var messageContext

    var body: some View {
        let on = messageContext.doNotDisturb != nil
        Button { messageContext.toggleDoNotDisturb() } label: {
            Label(on ? PhoneMessages.uiCardLeaveDoNotDisturb() : PhoneMessages.uiCardDoNotDisturb(),
                  systemImage: on ? "moon.fill" : "moon")
                .labelStyle(.iconOnly).foregroundStyle(on ? AnyShapeStyle(PhoneTheme.accent) : AnyShapeStyle(.foreground))
                .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
        }
        .keyboardShortcut(keys ? KeyboardShortcut("d", modifiers: [.command, .shift]) : nil)
        .accessibilityAddTraits(on ? .isSelected : [])
        .accessibilityIdentifier("card-quiet")
        .background {
            if on && keys {
                Button(PhoneMessages.uiCardLeaveDoNotDisturb()) { messageContext.leaveDoNotDisturb() }
                    .keyboardShortcut(.cancelAction).hidden().frame(width: 0, height: 0).accessibilityHidden(true)
            }
        }
    }
}
