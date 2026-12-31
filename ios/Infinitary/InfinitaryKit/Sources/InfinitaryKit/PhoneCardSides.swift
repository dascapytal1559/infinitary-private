import CryptoKit
import Foundation
import Observation

/// The side one card shows, how much of its thread the person has read, and a mark of what its face last drew, so the
/// back marks a revision that came while it showed (INF-2565). One object for each card, so a turn draws only its own card.
@MainActor @Observable public final class PhoneCardSide {
    public var turned = false { didSet { if turned != oldValue { changed?() } } }
    public var readCount: Int?
    /// A hash, since it is saved: a card with no offer draws its body (`PhoneCard.faceID`), whose words stay out of the
    /// phone's preferences.
    public fileprivate(set) var faceMark: String? { didSet { if faceMark != oldValue { changed?() } } }
    @ObservationIgnored fileprivate var changed: (() -> Void)?

    public func faceDrew(_ card: PhoneCard) { faceMark = Self.mark(card) }
    /// Whether the card's face has changed since it last showed.
    public func faceChanged(_ card: PhoneCard) -> Bool { faceMark != nil && faceMark != Self.mark(card) }

    private static func mark(_ card: PhoneCard) -> String {
        Data(SHA256.hash(data: Data(card.faceID.utf8))).base64EncodedString()
    }
}

/// INF-1560: the side each of one computer's cards was left on, kept on the phone until the card closes, so a card comes
/// back on it from being put aside, from a revision and from the app's own close. Only a card left on its
/// thread is saved: every other card starts on its face.
@MainActor public final class PhoneCardSides {
    private struct Saved: Codable, Equatable {
        /// The card's `lifecycleID`: a card closed and raised again under the same id has another one.
        var opening: String?
        var faceMark: String?
    }

    private let key: String
    private let defaults: UserDefaults?
    private var sides: [String: PhoneCardSide] = [:]
    /// The computer's open cards, the put-aside and waiting ones included, each with its opening. Until the computer's
    /// first list these are the saved cards.
    private var open: [String: String?]
    private var saved: [String: Saved]

    /// With no `defaults` the sides last only as long as this object.
    public init(computer pin: String, in defaults: UserDefaults?) {
        key = Self.prefix + pin; self.defaults = defaults
        saved = defaults?.data(forKey: key).flatMap { try? JSONDecoder().decode([String: Saved].self, from: $0) } ?? [:]
        open = saved.mapValues(\.opening)
        for (id, kept) in saved { sides[id] = made(turned: true, faceMark: kept.faceMark) }
    }

    public func side(_ id: String) -> PhoneCardSide {
        if let side = sides[id] { return side }
        let side = made()
        sides[id] = side
        return side
    }

    private func made(turned: Bool = false, faceMark: String? = nil) -> PhoneCardSide {
        let side = PhoneCardSide()
        side.turned = turned; side.faceMark = faceMark
        side.changed = { [weak self] in self?.save() }
        return side
    }

    /// The computer's own list of open cards. A card missing from it has closed, which leaving Home's stack is not.
    /// A side goes whenever its card's opening is another one than before, a card closed until now included, since its
    /// thread can have been read in Past.
    func opened(_ cards: [PhoneCard]) {
        let now = Dictionary(cards.map { ($0.id, $0.lifecycleID) }, uniquingKeysWith: { $1 })
        sides = sides.filter { open[$0.key] == now[$0.key] }
        open = now
        save()
    }

    /// Lets go of each closed card Home no longer shows, such as one read from Past.
    public func leave(except shown: Set<String>) {
        sides = sides.filter { shown.contains($0.key) || open[$0.key] != nil }
    }

    /// Lets go of the sides of every computer the phone no longer keeps.
    public static func keep(only pins: Set<String>, in defaults: UserDefaults = .standard) {
        for key in defaults.dictionaryRepresentation().keys where key.hasPrefix(prefix) && !pins.contains(String(key.dropFirst(prefix.count))) {
            defaults.removeObject(forKey: key)
        }
    }

    private static let prefix = "card-sides-"

    private func save() {
        guard let defaults else { return }
        var next: [String: Saved] = [:]
        for (id, side) in sides where side.turned {
            if let opening = open[id] { next[id] = Saved(opening: opening, faceMark: side.faceMark) }
        }
        guard next != saved else { return }
        saved = next
        if next.isEmpty { defaults.removeObject(forKey: key) } else { defaults.set(try? JSONEncoder().encode(next), forKey: key) }
    }
}
