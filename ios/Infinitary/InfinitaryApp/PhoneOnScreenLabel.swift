import InfinitaryKit
import SwiftUI

/// The page Settings shows in front, as the message box says it will be sent (docs/composer.md, "What is on screen"):
/// one line, and Remove from message, which takes it off this message alone.
/// From a keyboard, Tab in the box's field rings Remove from message, Return or Space presses it, Tab goes on to the first
/// waiting photo or back to the field, and Escape goes back to the field. The ring is one of the box's own
/// (`PhonePhotoLook`), so it goes as the photos' does.
struct PhoneOnScreenLabel: View {
    let place: PhoneOnScreen.Place
    @Binding var look: PhonePhotoLook
    let photos: [PhonePhoto]
    /// The box's field holds the focus, so the ring never takes the keys from it.
    let typing: Bool
    /// The box is the one shown, as for its photos.
    let here: Bool
    let remove: () -> Void
    let focusField: () -> Void
    @Environment(PhoneMessageContext.self) private var messageContext
    private var mayRing: Bool { here && !messageContext.crewBrowsing }

    var body: some View {
        HStack(spacing: 0) {
            Text(place.label).font(PhoneFont.caption).foregroundStyle(PhoneTheme.secondary)
                .lineLimit(1).truncationMode(.tail)
                .accessibilityIdentifier("on-screen")
            Button(action: remove) {
                Image(systemName: "xmark").font(.system(size: 12, weight: .semibold)).foregroundStyle(PhoneTheme.secondary)
                    .frame(width: 28, height: 28)
                    // Always there, so it moves with the cross: Tab also closes the keyboard, and a ring drawn then lands
                    // where the row will come to rest, off the cross until it gets there.
                    .overlay { RoundedRectangle(cornerRadius: 6).strokeBorder(PhoneTheme.accent, lineWidth: 2).opacity(look.onLabel ? 1 : 0) }
                    // The touch area reaches past the drawn line into the gaps around it, so the card gives up no more room.
                    .frame(width: 44, height: 44).contentShape(Rectangle())
            }
            .buttonStyle(.plain).padding(.vertical, -8)
            .accessibilityLabel(PhoneMessages.uiPictureViewerRemove())
            .accessibilityAddTraits(look.onLabel ? .isSelected : [])
            .accessibilityIdentifier("on-screen-remove")
        }
        .padding(.leading, PhoneTheme.space3)
        .background {
            PhoneBrowsingKeys(active: mayRing && look.onLabel && !typing, returnOpens: true, keys: [.next, .open, .stop],
                              yieldsToPresentations: true, onLost: { look.onLabel = false }) { key in
                switch key {
                case .next:
                    look.onLabel = false
                    if let first = photos.first { look.ring = first.id } else { focusField() }
                case .open: remove(); look.onLabel = false; focusField()
                case .stop: look.onLabel = false; focusField()
                case .left, .right, .up, .down: break
                }
            }.frame(width: 0, height: 0).accessibilityHidden(true)
        }
        .onChange(of: typing) { _, typing in if typing { look.onLabel = false } }
        .onChange(of: mayRing) { _, may in if !may { look.onLabel = false } }
        .onDisappear { look.onLabel = false }
    }
}

extension View {
    /// Tab in the message box's field goes to its label's Remove from message first; with no label the photos have the key.
    func tabReachesLabel(_ shown: Bool, _ look: Binding<PhonePhotoLook>, leaveField: @escaping () -> Void) -> some View {
        onKeyPress(keys: [.tab], phases: .down) { press in
            guard shown, press.modifiers.isDisjoint(with: [.command, .option, .control, .shift]) else { return .ignored }
            look.wrappedValue.onLabel = true
            leaveField()
            return .handled
        }
    }
}
