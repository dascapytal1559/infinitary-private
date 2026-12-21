import Foundation

/// `inf:projects:icon`'s answer: the picture as a base64 PNG.
struct PhoneProjectIcon: Decodable, Sendable { let png: String }

extension PhoneBoard {
    /// The icons the crew scene draws, by hash: each project's and each project group's.
    public var iconHashes: [String] { projects.flatMap { [$0.icon, $0.organization?.icon].compactMap(\.self) } }
}

extension ReadOnlySession {
    /// Reads each icon the board names and this phone does not hold yet. A read that fails is asked again by a later call.
    public func readProjectIcons() async {
        for hash in board?.iconHashes ?? [] where projectIcons[hash] == nil && !askedIcons.contains(hash) {
            askedIcons.insert(hash)
            defer { askedIcons.remove(hash) }
            guard let answer = try? await request(.projectIcon, args: [hash], as: PhoneProjectIcon?.self),
                  let png = Data(base64Encoded: answer.png) else { continue }
            projectIcons[hash] = png
        }
    }
}
