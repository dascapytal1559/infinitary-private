import InfinitaryKit
import SwiftUI
import UIKit

/// The project groups' suns (docs/crew-orbits.md, "Project suns"): each one's picture, made on the main thread for the
/// render thread to draw between the far and near crew.
struct PhoneSceneSuns: @unchecked Sendable {
    /// Each project group's picture by its group id, corners already rounded.
    var images: [String: CGImage] = [:]
    /// The glow's opacity at its centre.
    var glow = 0.1

    static let none = PhoneSceneSuns()
    /// A sun's icon and its glow, in screen points.
    static let iconPoints = 30.0, glowPoints = 46.0

    /// The groups that show a sun, in the scene's order: the project groups, never the first mate's ring.
    static func groups(_ roster: PhoneSceneRoster) -> [PhoneSceneRoster.Computer] {
        roster.computers.count > 1 ? roster.computers.filter { $0.id.hasPrefix(PhoneCrewGroups.prefix) && !$0.name.isEmpty } : []
    }

    /// The pictures of the last roster drawn, so a board change redraws only what changed.
    @MainActor final class Cache {
        private var drawn: [String: (key: String, image: CGImage)] = [:]

        func read(_ roster: PhoneSceneRoster, board: PhoneBoard?, icons: [String: Data], scheme: ColorScheme, theme: String) -> PhoneSceneSuns {
            var suns = PhoneSceneSuns(glow: scheme == .light ? 0.12 : 0.1)
            for group in PhoneSceneSuns.groups(roster) {
                let project = String(group.id.dropFirst(PhoneCrewGroups.prefix.count))
                let hash = board?.projects.first { $0.id == project }?.icon
                let data = hash.flatMap { icons[$0] }
                let key = [data == nil ? "initial" : hash ?? "", group.name, scheme == .light ? "light" : "dark", theme].joined(separator: "\n")
                if let held = drawn[group.id], held.key == key { suns.images[group.id] = held.image; continue }
                guard let image = PhoneSceneSuns.picture(name: group.name, icon: data, scheme: scheme) else { continue }
                drawn[group.id] = (key, image)
                suns.images[group.id] = image
            }
            return suns
        }
    }

    /// The project's icon, or its initial on a quiet tile, at three pixels a point with a 7-point corner radius.
    @MainActor static func picture(name: String, icon: Data?, scheme: ColorScheme) -> CGImage? {
        let side = iconPoints, bounds = CGRect(x: 0, y: 0, width: side, height: side)
        let traits = UITraitCollection(userInterfaceStyle: scheme == .light ? .light : .dark)
        let resolved = { (color: Color) in UIColor(color).resolvedColor(with: traits) }
        let format = UIGraphicsImageRendererFormat(for: traits)
        format.scale = 3; format.opaque = false; format.preferredRange = .standard
        return UIGraphicsImageRenderer(bounds: bounds, format: format).image { _ in
            let tile = UIBezierPath(roundedRect: bounds, cornerRadius: 7)
            if let picture = icon.flatMap(UIImage.init(data:)) {
                tile.addClip()
                picture.draw(in: bounds)
                return
            }
            resolved(PhoneTheme.panel).setFill(); tile.fill()
            let edge = UIBezierPath(roundedRect: bounds.insetBy(dx: 0.5, dy: 0.5), cornerRadius: 6.5)
            resolved(PhoneTheme.lineStrong).setStroke(); edge.stroke()
            let letter = NSAttributedString(string: initial(name), attributes: [
                .font: UIFont.systemFont(ofSize: 14, weight: .medium), .foregroundColor: resolved(PhoneTheme.secondary),
            ])
            let size = letter.size()
            letter.draw(at: CGPoint(x: (side - size.width) / 2, y: (side - size.height) / 2))
        }.cgImage
    }

    /// The letter a project without an icon shows (the desktop's `projectInitial`).
    static func initial(_ name: String) -> String {
        name.trimmingCharacters(in: .whitespacesAndNewlines).first.map { String($0).localizedUppercase } ?? "?"
    }
}
