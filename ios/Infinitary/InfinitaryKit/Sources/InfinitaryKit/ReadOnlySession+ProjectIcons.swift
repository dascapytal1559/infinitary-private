import Foundation

/// `inf:projects:icon`'s answer: the picture as a base64 PNG.
struct PhoneProjectIcon: Decodable, Sendable { let png: String }

extension ReadOnlySession {
    /// Reads each icon the board names and this phone does not hold yet. A read that fails is asked again by a later call.
    public func readProjectIcons() async {
        for hash in board?.projects.compactMap(\.icon) ?? [] where projectIcons[hash] == nil && !askedIcons.contains(hash) {
            askedIcons.insert(hash)
            defer { askedIcons.remove(hash) }
            guard let answer = try? await request(.projectIcon, args: [hash], as: PhoneProjectIcon?.self),
                  let png = Data(base64Encoded: answer.png) else { continue }
            projectIcons[hash] = png
        }
    }
}
