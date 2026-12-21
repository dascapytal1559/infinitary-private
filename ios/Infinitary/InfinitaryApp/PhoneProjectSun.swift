import InfinitaryKit
import SwiftUI
import UIKit

/// The project groups' suns (docs/crew-orbits.md, "Project suns"): each one's picture, made on the main thread for the
/// render thread to draw between the far and near crew, and the pictures of the organizations round them.
struct PhoneSceneSuns: @unchecked Sendable {
    /// Each project group's picture by its group id, three pixels a point: its icon with rounded corners, or its name.
    var images: [String: CGImage] = [:]
    /// Each organization's icon or letters by its id, which its press draws in the middle of its ring; empty on Names.
    var organizations: [String: CGImage] = [:]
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
    /// centers never cover each other, wherever their rings have turned them. 8 points keep them apart, and a touch
    /// target's 44 stay.
    static func nameRoom(_ group: PhoneSceneRoster.Computer, roster: PhoneSceneRoster, scale: CGFloat) -> Double {
        let others = roster.computers.filter { $0.id != group.id }
        // Every ring turns alike, so one turn of it holds every place two groups take beside each other.
        let turn = 360 / CharacterCatalog.shared.ring["groupDegS"]!, moments = roster.organizations.isEmpty ? 1 : 72
        let nearest = (0..<moments).flatMap { i -> [Double] in
            let turned = turn * Double(i) / Double(moments), at = roster.center(group, turned: turned)
            return others.map { roster.center($0, turned: turned) }.filter { abs($0.y - at.y) * scale < iconPoints }.map { abs($0.x - at.x) }
        }.min()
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
            let look = [scheme == .light ? "light" : "dark", theme]
            func kept(_ id: String, _ mark: [String], draw: () -> CGImage?) -> CGImage? {
                let key = (mark + look).joined(separator: "\n")
                if let held = drawn[id], held.key == key { return held.image }
                guard let image = draw() else { return nil }
                drawn[id] = (key, image)
                return image
            }
            func tile(_ id: String, letters: String, hash: String?) -> CGImage? {
                let data = hash.flatMap { icons[$0] }
                return kept(id, data == nil ? ["letters", letters] : ["icon", hash ?? ""]) {
                    PhoneSceneSuns.picture(letters: letters, icon: data, scheme: scheme)
                }
            }
            for group in PhoneSceneSuns.groups(roster) {
                if labels == .names {
                    let room = PhoneSceneSuns.nameRoom(group, roster: roster, scale: scale)
                    suns.images[group.id] = kept(group.id, ["name \(room)", group.name]) {
                        PhoneSceneSuns.namePicture(group.name, room: room, scheme: scheme)
                    }
                    continue
                }
                let id = String(group.id.dropFirst(PhoneCrewGroups.prefix.count))
                let project = board?.projects.first { $0.id == id }
                suns.images[group.id] = tile(group.id, letters: project?.key ?? PhoneSceneSuns.initial(group.name), hash: project?.icon)
            }
            for organization in labels == .names ? [] : roster.organizations {
                let group = board?.projects.lazy.compactMap(\.organization).first { PhoneCrewGroups.organizationPrefix + $0.id == organization.id }
                suns.organizations[organization.id] = tile(organization.id, letters: PhoneSceneSuns.initials(organization.name), hash: group?.icon)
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

    /// An icon, or its letters on a quiet tile, 30 points square at three pixels a point with a 7-point corner radius.
    @MainActor static func picture(letters: String, icon: Data?, scheme: ColorScheme) -> CGImage? {
        let traits = UITraitCollection(userInterfaceStyle: scheme == .light ? .light : .dark)
        let resolved = { (color: Color) in UIColor(color).resolvedColor(with: traits) }
        let picture = icon.flatMap(UIImage.init(data:))
        let bounds = CGRect(x: 0, y: 0, width: iconPoints, height: iconPoints)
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
            let words = fitted(letters, color: resolved(PhoneTheme.secondary)), size = words.size()
            words.draw(at: CGPoint(x: (iconPoints - size.width) / 2, y: (iconPoints - size.height) / 2))
        }.cgImage
    }

    /// A tile's letters as the desktop's `ProjectIcon` fits them in its square: fewer are larger, four stand closer
    /// together, and a wide set shrinks to keep 4 points clear inside the 1-point border on each side.
    private static func fitted(_ letters: String, color: UIColor) -> NSAttributedString {
        let sized = { (points: Double) in
            let words = NSMutableAttributedString(string: letters, attributes: [
                .font: UIFont.systemFont(ofSize: points, weight: .medium), .foregroundColor: color,
            ])
            // The spacing after the last letter would push the word off its center.
            if letters.count > 3 { words.addAttribute(.kern, value: -0.06 * points, range: NSRange(location: 0, length: words.length - 1)) }
            return words
        }
        let points = letters.count < 3 ? 14 : letters.count == 3 ? 11 : 8.5
        let words = sized(points), room = iconPoints - 10, width = words.size().width
        return width > room ? sized(points * room / width) : words
    }

    /// The letters a project group without an icon shows: its first two words' first letters (the desktop's `groupInitials`).
    static func initials(_ name: String) -> String {
        let words = name.split(whereSeparator: \.isWhitespace).prefix(2).map { initial(String($0)) }.joined()
        return words.isEmpty ? initial(name) : words
    }

    /// The letter a project without an icon or a key shows (the desktop's `projectInitial`).
    static func initial(_ name: String) -> String {
        name.trimmingCharacters(in: .whitespacesAndNewlines).first.map { String($0).localizedUppercase } ?? "?"
    }
}
