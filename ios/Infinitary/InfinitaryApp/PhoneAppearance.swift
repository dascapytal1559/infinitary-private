import InfinitaryKit
import SwiftUI
import UIKit

/// The captain's Approve and build on a theme of the phone's own (`PhoneLook`): the one owner of this device's choice.
/// A change is saved at once, so it survives a relaunch and an update, and it is never sent to the computer.
@MainActor @Observable final class PhoneAppearance {
    /// The choice: one theme, or Device, which wears `picks` by the device's own mode.
    var look: PhoneLook { didSet { look.save() } }
    /// Device's picks as kept (`PhoneThemePicks`), nil until Device first had them; they stay while another theme is
    /// chosen.
    private(set) var keptPicks: PhoneThemePicks? { didSet { keptPicks?.save() } }
    /// Whether the device itself is in Dark, as its window scene last told the window (`PhoneWindowLook`). The window's
    /// own style can be pinned by the pick it wears, so it never answers this.
    var deviceDark: Bool
    /// The person's own themes as each kept computer last sent them, by its pin (`PhoneOwnThemes`); this is their one
    /// writer.
    private var ownLists: [String: [PhoneOwnTheme]]
    /// The pin of the computer heard last, whose own themes Yours lists first.
    private var heardFrom: String?
    /// Every kept computer's own themes together, as Yours lists them.
    private(set) var ownThemes: [PhoneOwnTheme]
    /// The captain's Split at the fold (`PhoneFoldSplit`): off, an open iPhone Duo lays out as an iPad does.
    var splitAtFold: Bool { didSet { PhoneFoldSplit.save(splitAtFold) } }
    /// The captain's Maximize card (`PhoneCardMaximized`): Home's card takes the window wherever a side panel shares it.
    var cardMaximized: Bool { didSet { PhoneCardMaximized.save(cardMaximized) } }
    /// An explicit Show panels / Fold panels choice for the open split Duo. No choice means card first.
    private static let duoPanelsKey = "phone-panels-shown"
    var duoPanelsShown: Bool { didSet { UserDefaults.standard.set(duoPanelsShown, forKey: Self.duoPanelsKey) } }
    /// Whether this device has shown a fold, which brings Split at the fold into Settings → Appearance.
    private(set) var foldSeen: Bool
    /// The captain's off switch for the Pencil's placement (`PhonePencilTop`): off, the message box keeps to the foot.
    var pencilTop: Bool { didSet { PhonePencilTop.save(pencilTop) } }
    /// Whether this device has seen an Apple Pencil, which brings that switch into Settings → Appearance.
    private(set) var pencilSeen: Bool
    /// INF-9611: Swipe to decide (`PhoneSwipeToDecide`), off by default, saved on this device only.
    var swipeToDecide: Bool { didSet { PhoneSwipeToDecide.save(swipeToDecide) } }
    /// INF-14053: Group crew animation (`PhoneCrewGrouping`), saved on this device only; nil until this device chooses,
    /// which draws By computer whatever the computer's own choice.
    var crewGrouping: String? { didSet { if let crewGrouping { PhoneCrewGrouping.save(crewGrouping) } } }
    /// Project labels (`PhoneProjectLabels`), icons by default, saved on this device only.
    var projectLabels: PhoneProjectLabels { didSet { PhoneProjectLabels.save(projectLabels) } }

    init() {
        look = PhoneLook.saved()
        keptPicks = PhoneThemePicks.saved()
        deviceDark = UITraitCollection.current.userInterfaceStyle == .dark
        let lists = PhoneOwnThemes.saved(), together = PhoneOwnThemes.together(lists)
        PhoneOwnPalettes.keep(together)
        ownLists = lists
        ownThemes = together
        splitAtFold = PhoneFoldSplit.saved()
        cardMaximized = PhoneCardMaximized.saved()
        foldSeen = PhoneFoldSplit.foldSeen()
        pencilTop = PhonePencilTop.saved()
        pencilSeen = PhonePencilTop.pencilSeen()
        swipeToDecide = PhoneSwipeToDecide.saved()
        crewGrouping = PhoneCrewGrouping.saved()
        projectLabels = PhoneProjectLabels.saved()
        duoPanelsShown = UserDefaults.standard.bool(forKey: Self.duoPanelsKey)
    }

    /// A window reported a fold running down it, as an iPhone Duo open like a book does.
    func sawFold() {
        guard !foldSeen else { return }
        foldSeen = true
        PhoneFoldSplit.saveFoldSeen()
    }

    /// A computer's own crew grouping was heard: a device that has not chosen starts from it, once, and keeps it.
    func heardCrewGrouping(_ grouping: String?) {
        guard crewGrouping == nil, let seeded = PhoneCrewGrouping.seed(heard: grouping) else { return }
        crewGrouping = seeded
    }

    /// The window saw an Apple Pencil touch or hover, or iPadOS expects Pencil input.
    func sawPencil() {
        guard !pencilSeen else { return }
        pencilSeen = true
        PhonePencilTop.savePencilSeen()
    }

    /// The computer with `pin` sent its own themes again. Another kept computer's list stays, so a pick from it survives
    /// showing this one; a pick no kept computer lists any longer goes back to its base, as the computer's own window
    /// does when the theme it wears is removed.
    func heard(_ themes: [PhoneOwnTheme], from pin: String) {
        heardFrom = pin
        var lists = ownLists
        lists[pin] = themes
        keep(lists)
    }

    /// The kept computers changed: a forgotten one's own themes leave Yours with it.
    func kept(_ pins: Set<String>) {
        keep(ownLists.filter { pins.contains($0.key) })
    }

    private func keep(_ lists: [String: [PhoneOwnTheme]]) {
        let together = PhoneOwnThemes.together(lists, first: heardFrom)
        if lists != ownLists { ownLists = lists; PhoneOwnThemes.save(lists) }
        guard together != ownThemes else { return }
        let base = look.style
        PhoneOwnPalettes.keep(together)
        ownThemes = together
        if case .own(let id) = look, !together.contains(where: { $0.id == id }) { look = base == .light ? .light : base == .dark ? .dark : .device }
        // A pick no kept computer lists any longer wears its own plain Light or Dark, as on the computer.
        if let kept = keptPicks {
            let left = kept.without { pick in
                if case .own(let id) = pick { !together.contains { $0.id == id } } else { false }
            }
            if left != kept { keptPicks = left }
        }
    }

    /// Whether Device is chosen, which Settings shows as the System Light/Dark switch turned on.
    var following: Bool { look == .device }

    /// Device's picks, plain Light and Dark until any are kept.
    var picks: PhoneThemePicks { keptPicks ?? .plain }

    /// What the window wears: the choice, or under Device the pick for the device's own mode.
    var worn: PhoneLook { following ? picks.worn(dark: deviceDark) : look }

    /// The System Light/Dark switch. On brings the kept picks back, or with none kept puts the theme worn in its base's
    /// pick; off keeps what is worn and keeps both picks for the next time, as the computer's switch does.
    func follow(_ on: Bool) {
        guard on != following else { return }
        if on {
            keptPicks = PhoneThemePicks.starting(kept: keptPicks, worn: look, wornDark: look.isDark(own: ownThemes))
            look = .device
        } else {
            let wearing = worn
            keptPicks = picks
            look = wearing
        }
    }

    /// A press on a tile: under Device it sets the pick of the tile's own base; otherwise it is the one theme worn.
    func choose(_ choice: PhoneLook) {
        guard following else { look = choice; return }
        guard let dark = choice.isDark(own: ownThemes) else { return }
        keptPicks = picks.with(choice, dark: dark)
    }

    /// Every theme in the order Settings lists them: Dark, Light, the built-in themes, then Yours.
    var looks: [PhoneLook] { PhoneLook.themes + ownThemes.map { .own($0.id) } }

    /// The themes a Device pick's group offers, its own base's, Yours included.
    func looks(dark: Bool) -> [PhoneLook] { looks.filter { $0.isDark(own: ownThemes) == dark } }

    /// The next choice to the left (-1) or right (1) of the current one, kept at the ends, as a segmented control's
    /// arrows move. Under Device the arrows move the Dark (`dark`) or Light pick within its own group.
    func step(by offset: Int, dark: Bool? = nil) {
        if following {
            let dark = dark ?? deviceDark, group = looks(dark: dark)
            let current = picks.worn(dark: dark)
            // A pick of the other base sits in no group of its own, so an arrow starts it at the group's first.
            guard let at = group.firstIndex(of: current) else {
                if let first = group.first { keptPicks = picks.with(first, dark: dark) }
                return
            }
            if group.indices.contains(at + offset) { keptPicks = picks.with(group[at + offset], dark: dark) }
            return
        }
        let looks = looks
        guard let at = looks.firstIndex(of: look), looks.indices.contains(at + offset) else { return }
        look = looks[at + offset]
    }
}

extension PhoneLook {
    /// Device leaves the window to the system's own setting, so iOS's Automatic switching keeps working; a built-in
    /// color theme sets its base, so everything that knows only Dark and Light follows that.
    var style: UIUserInterfaceStyle {
        switch self {
        case .device: .unspecified
        case .dark: .dark
        case .light: .light
        case .theme(let theme): theme.style
        case .own(let id): PhoneOwnPalettes.entry(id: id).map { $0.theme.isDark ? .dark : .light } ?? .unspecified
        }
    }

    /// What the window's theme trait carries: a built-in theme's id, an own theme's key, or nothing.
    var traitValue: String? {
        switch self {
        case .device, .dark, .light: nil
        case .theme(let theme): theme.rawValue
        case .own(let id): PhoneOwnPalettes.entry(id: id)?.key
        }
    }
}

/// Sets the style and the color theme of the window it sits in. Sheets, the keyboard, card web views and the crew all
/// read their appearance from that window, so one setting changes every screen at once. Each window of an iPad's several
/// windows carries its own copy, so a new window starts in the chosen theme too. SwiftUI's own views read the theme
/// through the trait's bridged environment value (`PhoneColorThemeTrait`).
///
/// Under Device it also tells `sawDevice` the device's own mode, read from the window's scene, whose traits no window
/// override reaches, at first and on each change, so the appearance can wear the matching pick.
struct PhoneWindowLook: UIViewRepresentable {
    /// What the window wears (`PhoneAppearance.worn`).
    let look: PhoneLook
    /// Whether Device is chosen: a worn pick on the device's own base then leaves the style to the system, so iOS's
    /// Automatic switching and every system surface change with no wait for the next pick.
    var following = false
    /// The own themes kept, so a theme saved again under its name reaches the window as its new key.
    let ownThemes: [PhoneOwnTheme]
    var sawDevice: (Bool) -> Void = { _ in }

    func makeUIView(context: Context) -> Marker {
        let view = Marker()
        view.isUserInteractionEnabled = false
        view.isAccessibilityElement = false
        return view
    }

    func updateUIView(_ view: Marker, context: Context) {
        view.sawDevice = sawDevice
        view.drawn = Marker.Drawn(style: look.style, theme: look.traitValue, following: following)
    }

    final class Marker: UIView {
        struct Drawn: Equatable { var style: UIUserInterfaceStyle = .unspecified, theme: String?, following = false }
        var drawn = Drawn() { didSet { if drawn != oldValue { apply() } } }
        var sawDevice: (Bool) -> Void = { _ in }
        private var watched: (scene: UIWindowScene, registration: any UITraitChangeRegistration)?

        override func didMoveToWindow() {
            super.didMoveToWindow()
            watchScene()
            apply()
        }

        /// The scene's own mode, told at once and again on each change, as Automatic switching at sunset changes it.
        private func watchScene() {
            let scene = window?.windowScene
            guard scene !== watched?.scene else { return }
            if let watched { watched.scene.unregisterForTraitChanges(watched.registration) }
            watched = nil
            guard let scene else { return }
            let registration = scene.registerForTraitChanges([UITraitUserInterfaceStyle.self]) { [weak self] (scene: UIWindowScene, _: UITraitCollection) in
                self?.told(scene)
            }
            watched = (scene, registration)
            told(scene)
        }

        private func told(_ scene: UIWindowScene) {
            let dark = scene.traitCollection.userInterfaceStyle == .dark
            // The appearance changes while SwiftUI may be updating views, so it hears after this pass.
            DispatchQueue.main.async { [sawDevice] in sawDevice(dark) }
            apply()
        }

        private func apply() {
            guard let window else { return }
            let device = window.windowScene?.traitCollection.userInterfaceStyle ?? .unspecified
            let style = drawn.following && drawn.style == device ? .unspecified : drawn.style
            if window.overrideUserInterfaceStyle != style { window.overrideUserInterfaceStyle = style }
            // UIKit raises on reading an override that was never set, so ask whether it is there first.
            let overrides = window.traitOverrides, set = overrides.contains(PhoneColorThemeTrait.self)
            if let theme = drawn.theme {
                if !set || overrides[PhoneColorThemeTrait.self] != theme { window.traitOverrides[PhoneColorThemeTrait.self] = theme }
            } else if set {
                window.traitOverrides.remove(PhoneColorThemeTrait.self)
            }
        }
    }
}
