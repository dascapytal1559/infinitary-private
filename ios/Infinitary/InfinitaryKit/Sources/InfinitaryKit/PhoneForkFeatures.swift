import Foundation

/// The features starred on this device, by name: saved here and never sent, as each computer keeps its own.
public enum PhoneForkStars {
    static let key = "phone-fork-stars"

    public static func saved(in defaults: UserDefaults = .standard) -> Set<String> {
        Set(defaults.stringArray(forKey: key) ?? [])
    }

    /// Stars or unstars one feature, and answers what is now starred.
    public static func toggle(_ name: String, in defaults: UserDefaults = .standard) -> Set<String> {
        var starred = saved(in: defaults)
        if starred.remove(name) == nil { starred.insert(name) }
        defaults.set(starred.sorted(), forKey: key)
        return starred
    }
}
