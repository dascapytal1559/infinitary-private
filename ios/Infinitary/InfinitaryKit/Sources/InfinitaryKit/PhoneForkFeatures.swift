import Foundation

/// One area of the fork's features as the computer answers them for Settings → Features (`forkFeatureList` in
/// src/shared/forkFeatures.ts), already in the desktop's order, which the phone keeps.
public struct PhoneForkArea: Equatable, Sendable, Identifiable {
    public struct Feature: Equatable, Sendable, Identifiable {
        public let name: String
        public let summary: String
        public var id: String { name }
    }

    public let area: String
    /// The features upstream has since built its own way, drawn greyed out.
    public let superseded: Bool
    public let features: [Feature]
    public var id: String { area }

    public static func list(_ answer: PhoneJSON) -> [PhoneForkArea] {
        answer.list.compactMap { group in
            guard let area = group["area"].text else { return nil }
            return PhoneForkArea(area: area, superseded: group["superseded"].flag, features: group["features"].list.compactMap {
                guard let name = $0["name"].text else { return nil }
                return Feature(name: name, summary: $0["summary"].text ?? "")
            })
        }
    }
}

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
