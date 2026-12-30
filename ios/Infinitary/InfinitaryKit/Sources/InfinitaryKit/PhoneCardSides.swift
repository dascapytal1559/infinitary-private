import Foundation
import Observation

/// The side one card shows, how much of its thread the person has read, and the offer its face last showed, so the back
/// marks a revision that came while it showed (INF-2565). One object for each card, so a turn draws only its own card.
@MainActor @Observable public final class PhoneCardSide {
    public var turned = false { didSet { if turned != oldValue { changed?() } } }
    public var readCount: Int?
    public var faceOffer: String? { didSet { if faceOffer != oldValue { changed?() } } }
    @ObservationIgnored fileprivate var changed: (() -> Void)?
}

/// INF-1560: the side each of one computer's cards was left on, kept on the phone until the card closes, so a card comes
/// back on it from being put aside, from a revision and from the app's own close. Only a card left on its
/// thread is saved: every other card starts on its face.
@MainActor public final class PhoneCardSides {
    private struct Saved: Codable, Equatable {
        /// The card's `lifecycleID`: a card closed and raised again under the same id has another one.
        var opening: String?
        var faceOffer: String?
    }

    private let key: String
    private let defaults: UserDefaults
    private var sides: [String: PhoneCardSide] = [:]
    /// The computer's open cards, the put-aside and waiting ones included, each with its opening. Until the computer's
    /// first list these are the saved cards.
    private var open: [String: String?]
    private var saved: [String: Saved]

    public init(computer pin: String, in defaults: UserDefaults = .standard) {
        key = Self.key(pin); self.defaults = defaults
        saved = defaults.data(forKey: key).flatMap { try? JSONDecoder().decode([String: Saved].self, from: $0) } ?? [:]
        open = saved.mapValues(\.opening)
        for (id, kept) in saved { sides[id] = made(turned: true, faceOffer: kept.faceOffer) }
    }

    public func side(_ id: String) -> PhoneCardSide {
        if let side = sides[id] { return side }
        let side = made()
        sides[id] = side
        return side
    }

    private func made(turned: Bool = false, faceOffer: String? = nil) -> PhoneCardSide {
        let side = PhoneCardSide()
        side.turned = turned; side.faceOffer = faceOffer
        side.changed = { [weak self] in self?.save() }
        return side
    }

    /// The computer's own list of open cards. A card missing from it has closed, which leaving Home's stack is not.
    func opened(_ cards: [PhoneCard]) {
        let now = Dictionary(cards.map { ($0.id, $0.lifecycleID) }, uniquingKeysWith: { $1 })
        for (id, opening) in open where now[id] != .some(opening) { sides[id] = nil }
        open = now
        save()
    }

    /// Lets go of each closed card Home no longer shows, such as one read from Past.
    public func leave(except shown: Set<String>) {
        sides = sides.filter { shown.contains($0.key) || open[$0.key] != nil }
    }

    /// Lets go of a forgotten computer's sides.
    public static func forget(computer pin: String, in defaults: UserDefaults = .standard) {
        defaults.removeObject(forKey: key(pin))
    }

    private static func key(_ pin: String) -> String { "card-sides-\(pin)" }

    private func save() {
        var next: [String: Saved] = [:]
        for (id, side) in sides where side.turned {
            if let opening = open[id] { next[id] = Saved(opening: opening, faceOffer: side.faceOffer) }
        }
        guard next != saved else { return }
        saved = next
        if next.isEmpty { defaults.removeObject(forKey: key) } else { defaults.set(try? JSONEncoder().encode(next), forKey: key) }
    }
}
