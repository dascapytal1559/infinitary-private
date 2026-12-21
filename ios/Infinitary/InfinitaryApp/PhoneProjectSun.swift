import InfinitaryKit
import SwiftUI
import UIKit

/// The project groups' suns (docs/crew-orbits.md, "Project suns"): each one's picture, made on the main thread for the
/// render thread to draw between the far and near crew.
struct PhoneSceneSuns: @unchecked Sendable {
    /// Each project group's picture by its group id, three pixels a point: its icon with rounded corners, or its name.
    var images: [String: CGImage] = [:]
    /// The glow's opacity at its centre.
    var glow = 0.1

    static let none = PhoneSceneSuns()
    /// A sun's icon and its glow, in screen points.
    static let iconPoints = 30.0, glowPoints = 46.0
    /// The widest a name is drawn, in screen points.
    static let namePoints = 150.0
    static let pixelsPerPoint = 3.0

    /// A picture's size in screen points.
    static func points(_ image: CGImage) -> CGSize {
        CGSize(width: Double(image.width) / pixelsPerPoint, height: Double(image.height) / pixelsPerPoint)
    }

    /// The widest a group's name may be drawn, in screen points: two names on one line held to the distance between their
    /// centers never cover each other. 8 points keep them apart, and a touch target's 44 stay.
    static func nameRoom(_ group: PhoneSceneRoster.Computer, roster: PhoneSceneRoster, scale: CGFloat) -> Double {
        let nearest = roster.computers.filter { $0.id != group.id && abs($0.y - group.y) * scale < iconPoints }.map { abs($0.x - group.x) }.min()
        let room = nearest.map { Double($0 * scale) - 8 } ?? namePoints
        return min(namePoints, max(44, room)).rounded()
    }

    /// The groups that show a sun, in the scene's order: the project groups, never the first mate's ring.
    static func groups(_ roster: PhoneSceneRoster) -> [PhoneSceneRoster.Computer] {
        roster.computers.count > 1 ? roster.computers.filter { $0.id.hasPrefix(PhoneCrewGroups.prefix) && !$0.name.isEmpty } : []
    }

    /// The pictures of the last roster drawn, so a board change redraws only what changed.
    @MainActor final class Cache {
        private var drawn: [String: (key: String, image: CGImage)] = [:]

        func read(_ roster: PhoneSceneRoster, board: PhoneBoard?, icons: [String: Data], labels: PhoneProjectLabels,
                  scale: CGFloat, scheme: ColorScheme, theme: String) -> PhoneSceneSuns {
            var suns = PhoneSceneSuns(glow: scheme == .light ? 0.12 : 0.1)
            for group in PhoneSceneSuns.groups(roster) {
                let id = String(group.id.dropFirst(PhoneCrewGroups.prefix.count))
                let project = board?.projects.first { $0.id == id }
                let hash = project?.icon
                let data = hash.flatMap { icons[$0] }
                let room = PhoneSceneSuns.nameRoom(group, roster: roster, scale: scale)
                let mark = labels == .names ? "name \(room)" : data == nil ? "initial \(project?.key ?? "")" : hash ?? ""
                let key = [mark, group.name, scheme == .light ? "light" : "dark", theme].joined(separator: "\n")
                if let held = drawn[group.id], held.key == key { suns.images[group.id] = held.image; continue }
                let image = labels == .names ? PhoneSceneSuns.namePicture(group.name, room: room, scheme: scheme)
                    : PhoneSceneSuns.picture(name: group.name, key: project?.key, icon: data, scheme: scheme)
                guard let image else { continue }
                drawn[group.id] = (key, image)
                suns.images[group.id] = image
            }
            return suns
        }
    }

    /// The project's name on one line at 14 points medium, cut with an ellipsis at `room`, three pixels a point.
    @MainActor static func namePicture(_ name: String, room: Double, scheme: ColorScheme) -> CGImage? {
        let traits = UITraitCollection(userInterfaceStyle: scheme == .light ? .light : .dark)
        let line = NSMutableParagraphStyle()
        line.lineBreakMode = .byTruncatingTail
        line.alignment = .center
        let medium = UIFontDescriptor(fontAttributes: [
            .name: "SpaceGrotesk-Light",
            UIFontDescriptor.AttributeName(rawValue: kCTFontVariationAttribute as String): [0x7767_6874: 500], // the weight axis, `wght`
        ])
        let words = NSAttributedString(string: name, attributes: [
            .font: UIFont(descriptor: medium, size: 14), .paragraphStyle: line,
            .foregroundColor: UIColor(PhoneTheme.text).resolvedColor(with: traits),
        ])
        let bounds = CGRect(x: 0, y: 0, width: min(room, words.size().width.rounded(.up)), height: iconPoints)
        let format = UIGraphicsImageRendererFormat(for: traits)
        format.scale = pixelsPerPoint; format.opaque = false; format.preferredRange = .standard
        return UIGraphicsImageRenderer(bounds: bounds, format: format).image { _ in
            let height = words.size().height
            words.draw(with: CGRect(x: 0, y: (iconPoints - height) / 2, width: bounds.width, height: height),
                       options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine], context: nil)
        }.cgImage
    }

    /// The project's icon, or its key (else its initial) on a quiet tile, at three pixels a point with a 7-point corner
    /// radius. The tile widens past 30 points to hold a key of up to four letters at 14 points, 6 points each side, as
    /// the desktop's `ProjectIcon` does.
    @MainActor static func picture(name: String, key: String?, icon: Data?, scheme: ColorScheme) -> CGImage? {
        let side = iconPoints
        let traits = UITraitCollection(userInterfaceStyle: scheme == .light ? .light : .dark)
        let resolved = { (color: Color) in UIColor(color).resolvedColor(with: traits) }
        let picture = icon.flatMap(UIImage.init(data:))
        let letters = NSAttributedString(string: key ?? initial(name), attributes: [
            .font: UIFont.systemFont(ofSize: 14, weight: .medium), .foregroundColor: resolved(PhoneTheme.secondary),
        ])
        let size = letters.size()
        let width = picture == nil ? max(side, (size.width + 12).rounded(.up)) : side
        let bounds = CGRect(x: 0, y: 0, width: width, height: side)
        let format = UIGraphicsImageRendererFormat(for: traits)
        format.scale = pixelsPerPoint; format.opaque = false; format.preferredRange = .standard
        return UIGraphicsImageRenderer(bounds: bounds, format: format).image { _ in
            let tile = UIBezierPath(roundedRect: bounds, cornerRadius: 7)
            if let picture {
                tile.addClip()
                picture.draw(in: bounds)
                return
            }
            resolved(PhoneTheme.panel).setFill(); tile.fill()
            let edge = UIBezierPath(roundedRect: bounds.insetBy(dx: 0.5, dy: 0.5), cornerRadius: 6.5)
            resolved(PhoneTheme.lineStrong).setStroke(); edge.stroke()
            letters.draw(at: CGPoint(x: (width - size.width) / 2, y: (side - size.height) / 2))
        }.cgImage
    }

    /// The letter a project without an icon or a key shows (the desktop's `projectInitial`).
    static func initial(_ name: String) -> String {
        name.trimmingCharacters(in: .whitespacesAndNewlines).first.map { String($0).localizedUppercase } ?? "?"
    }
}
