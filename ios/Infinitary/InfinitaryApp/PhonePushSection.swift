import InfinitaryKit
import SwiftUI

/// INF-4794: Notifications, saying whether this phone gets a notification for each card while Infinitary is closed,
/// with iOS's own Settings as the one switch (docs/ios.md, "Card pushes"). INF-14041 gave it its own page under
/// This phone, whose title names it, so it draws no heading of its own. While notifications are on and the computer takes
/// it, the phone picks which cards it is pushed from the computer's own three choices (docs/phone-push.md, "Each phone's
/// choice").
struct PhonePushSection: View {
    let session: ReadOnlySession
    let pushes: PhonePushes
    @Environment(\.openURL) private var openURL

    private var mac: String { session.mac.name }

    var body: some View {
        VStack(alignment: .leading, spacing: PhoneTheme.space2) {
            Text(line).font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary)
                .accessibilityIdentifier("push-state")
            if session.homeTakesPushes, pushes.permission == .on, pushes.homeTakesCards {
                PhoneList {
                    ForEach(Self.choices, id: \.choice) { row in
                        Button { Task { await pushes.choose(row.choice) } } label: {
                            HStack(spacing: PhoneTheme.space3) {
                                Text(row.label).font(PhoneFont.body).foregroundStyle(PhoneTheme.text)
                                Spacer(minLength: 0)
                                PhoneRadio(on: row.choice == pushes.choice)
                            }
                            .padding(.horizontal, PhoneTheme.space4).padding(.vertical, PhoneTheme.space3)
                            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).contentShape(Rectangle())
                        }
                        .buttonStyle(PhoneRowStyle())
                        .accessibilityAddTraits(row.choice == pushes.choice ? .isSelected : [])
                        .accessibilityIdentifier("push-cards-\(row.choice.rawValue)")
                    }
                }
            }
            if session.homeTakesPushes {
                PhoneChoiceRow {
                    if pushes.permission == .notAsked {
                        Button(PhoneMessages.phonePushTurnOn()) { Task { await pushes.turnOn() } }
                            .buttonStyle(PhoneChoiceStyle(.primary)).accessibilityIdentifier("push-settings-turn-on")
                    } else {
                        Button(PhoneMessages.phoneSettingsNotificationsOpen()) {
                            if let url = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(url) }
                        }.buttonStyle(PhoneChoiceStyle(.secondary)).accessibilityIdentifier("push-open-settings")
                    }
                }
            }
        }
        .accessibilityElement(children: .contain).accessibilityIdentifier("push-section")
    }

    /// The computer's Notify me choices, in its order and words.
    private static let choices: [(choice: PhonePushChoice, label: String)] = [
        (.priority, PhoneMessages.settingsGeneralNotifyDisasterUrgent()),
        (.every, PhoneMessages.settingsGeneralNotifyEvery()),
        (.off, PhoneMessages.settingsGeneralNotifyOff()),
    ]

    private var line: String {
        guard session.homeTakesPushes else { return PhoneMessages.phoneSettingsNotificationsUpdate(computer: mac) }
        switch pushes.permission {
        case .on where pushes.pushed == .off:
            return PhoneMessages.phoneSettingsNotificationsChosenOff(computer: mac, device: phoneDeviceName)
        case .on where pushes.pushed == .priority:
            return PhoneMessages.phoneSettingsNotificationsDisasterUrgent(computer: mac, device: phoneDeviceName)
        case .on: return PhoneMessages.phoneSettingsNotificationsOn(computer: mac, device: phoneDeviceName)
        case .off: return PhoneMessages.phoneSettingsNotificationsOff(computer: mac, device: phoneDeviceName)
        case .notAsked, nil:
            return pushes.pushed == .priority ? PhoneMessages.phoneSettingsNotificationsNotAskedPriority(computer: mac)
                                              : PhoneMessages.phoneSettingsNotificationsNotAsked(computer: mac)
        }
    }
}
