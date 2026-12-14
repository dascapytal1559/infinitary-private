import Foundation

/// Group crew animation by project on this device: off by default, saved beside this device's Theme and never sent
/// to the computer, whose own switch a small screen should not have to follow.
public enum PhoneCrewGrouping {
    static let key = "phone-crew-grouping"

    public static func saved(in defaults: UserDefaults = .standard) -> Bool {
        defaults.bool(forKey: key)
    }

    public static func save(_ enabled: Bool, in defaults: UserDefaults = .standard) {
        defaults.set(enabled, forKey: key)
    }
}
