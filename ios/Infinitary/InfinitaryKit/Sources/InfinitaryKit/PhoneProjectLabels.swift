import Foundation

/// Project labels on this device: what marks a project's group on Home, its icon (the default) or its name. Saved
/// beside this device's grouping switch and never sent to the computer.
public enum PhoneProjectLabels: String, CaseIterable, Sendable {
    case icons, names

    static let key = "phone-project-labels"

    public static func saved(in defaults: UserDefaults = .standard) -> PhoneProjectLabels {
        defaults.string(forKey: key).flatMap(PhoneProjectLabels.init(rawValue:)) ?? .icons
    }

    public static func save(_ labels: PhoneProjectLabels, in defaults: UserDefaults = .standard) {
        defaults.set(labels.rawValue, forKey: key)
    }
}
