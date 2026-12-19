import Foundation

/// The captain's Approve and build on a theme of the phone's own: Infinitary on iPhone and iPad keeps its Theme on the
/// device, apart from the computer's, and offers to match the device, Dark, Light or a built-in color theme (INF-6888's
/// part 3, the captain's "each client can choose its own theme"). The choice is saved in this app's own defaults, never
/// in the connection file, so Leave, Forget, Removed and joining another computer keep it, and it never reaches the
/// computer. Nothing saved, or a value this version does not know, reads as matching the device. One of the person's own
/// themes, from the lists the kept computers last sent (`PhoneOwnThemes`), is saved by its `own-` id too. Matching the
/// device wears Device's two picks (`PhoneThemePicks`), which Settings shows as the System Light/Dark switch.
public enum PhoneLook: Hashable, Sendable, CaseIterable, RawRepresentable {
    case device, dark, light
    case theme(PhoneColorTheme)
    case own(String)

    /// Device, Dark and Light first, then the built-in themes in the computer's order.
    public static var allCases: [PhoneLook] { [.device] + themes }

    /// The themes the tiles offer, without Device, which the System Light/Dark switch stands for: Dark, Light, then the
    /// built-in themes in the computer's order.
    public static var themes: [PhoneLook] { [.dark, .light] + PhoneColorTheme.allCases.map(PhoneLook.theme) }

    /// What the phone-theme key saves: device, dark, light or a built-in theme's id, as the computer names it.
    public var rawValue: String {
        switch self {
        case .device: "device"
        case .dark: "dark"
        case .light: "light"
        case .theme(let theme): theme.rawValue
        case .own(let id): id
        }
    }

    public init?(rawValue: String) {
        switch rawValue {
        case "device": self = .device
        case "dark": self = .dark
        case "light": self = .light
        case let id where id.hasPrefix("own-"): self = .own(id)
        default:
            guard let theme = PhoneColorTheme(rawValue: rawValue) else { return nil }
            self = .theme(theme)
        }
    }

    /// The words on the choice: Device under the computer's name for its switch, Dark and Light as short as the
    /// computer's, a built-in theme under its maker's name in every language, one of the person's own under the name
    /// they gave it.
    public var words: String {
        switch self {
        case .device: PhoneMessages.settingsAppearanceFollowSystem()
        case .dark: PhoneMessages.phoneLookDark()
        case .light: PhoneMessages.phoneLookLight()
        case .theme(let theme): theme.name
        case .own(let id): PhoneOwnThemes.together(PhoneOwnThemes.saved()).first { $0.id == id }?.name ?? id
        }
    }

    /// The built-in theme this choice draws, if any.
    public var colorTheme: PhoneColorTheme? {
        if case .theme(let theme) = self { theme } else { nil }
    }

    /// Whether the choice sits on Dark, an own theme by the kept list `own`; nil for Device and an own theme not listed.
    public func isDark(own: [PhoneOwnTheme]) -> Bool? {
        switch self {
        case .device: nil
        case .dark: true
        case .light: false
        case .theme(let theme): theme.isDark
        case .own(let id): own.first { $0.id == id }?.isDark
        }
    }

    static let key = "phone-theme"

    public static func saved(in defaults: UserDefaults = .standard) -> PhoneLook {
        defaults.string(forKey: key).flatMap(PhoneLook.init(rawValue:)) ?? .device
    }

    public func save(in defaults: UserDefaults = .standard) {
        defaults.set(rawValue, forKey: Self.key)
    }
}

/// Device's two picks (docs/themes.md, "Following the computer"): while the phone's theme is `PhoneLook.device`, it
/// wears `light` while the device is in Light and `dark` while it is in Dark. Each pick is Dark, Light, a built-in theme
/// or an own theme, either base in either pick. They are kept in defaults of their own beside the phone-theme key and
/// stay while another theme is chosen, so turning Device on again brings both back; an older build reads Device alone
/// and wears plain Light and Dark.
public struct PhoneThemePicks: Hashable, Sendable {
    public var light: PhoneLook
    public var dark: PhoneLook

    public init(light: PhoneLook, dark: PhoneLook) {
        self.light = light
        self.dark = dark
    }

    public static let plain = PhoneThemePicks(light: .light, dark: .dark)

    /// The pick worn while the device is in Dark (`dark`) or Light.
    public func worn(dark: Bool) -> PhoneLook { dark ? self.dark : light }

    /// These picks with `choice` in the Dark (`dark`) or Light pick, as a press on a tile of that base sets it.
    public func with(_ choice: PhoneLook, dark: Bool) -> PhoneThemePicks {
        var picks = self
        if dark { picks.dark = choice } else { picks.light = choice }
        return picks
    }

    /// Each pick `gone` names back to its own plain Light or Dark, as when an own theme in it is removed.
    public func without(_ gone: (PhoneLook) -> Bool) -> PhoneThemePicks {
        PhoneThemePicks(light: gone(light) ? .light : light, dark: gone(dark) ? .dark : dark)
    }

    /// Device turned on: the kept picks come back. With none kept, the theme worn goes in the pick of its base
    /// (`wornDark`, nil when it has none) and the other pick is plain, as on the computer.
    public static func starting(kept: PhoneThemePicks?, worn: PhoneLook, wornDark: Bool?) -> PhoneThemePicks {
        if let kept { return kept }
        guard let wornDark, worn != .device else { return .plain }
        return plain.with(worn, dark: wornDark)
    }

    static let lightKey = "phone-theme-light", darkKey = "phone-theme-dark"

    /// The kept picks, or nil before Device first had them; a pick this build cannot read is its plain base.
    public static func saved(in defaults: UserDefaults = .standard) -> PhoneThemePicks? {
        let light = defaults.string(forKey: lightKey), dark = defaults.string(forKey: darkKey)
        guard light != nil || dark != nil else { return nil }
        func pick(_ raw: String?, _ plain: PhoneLook) -> PhoneLook {
            raw.flatMap(PhoneLook.init(rawValue:)).flatMap { $0 == .device ? nil : $0 } ?? plain
        }
        return PhoneThemePicks(light: pick(light, .light), dark: pick(dark, .dark))
    }

    public func save(in defaults: UserDefaults = .standard) {
        defaults.set(light.rawValue, forKey: Self.lightKey)
        defaults.set(dark.rawValue, forKey: Self.darkKey)
    }
}

/// The captain, on an iPhone Duo open like a book: "is there a way for the user to not split the view, but instead see
/// what an ipad would see?" Split at the fold, under Settings → Appearance, is this device's own switch, saved beside
/// its Theme and never sent to the computer. On, the default, the open Duo keeps Tasks and Activity on one side of the
/// fold and Home on the other; off, it lays out as an iPad does. Whether this device has shown a fold is saved too, so
/// the switch stays in Settings while the phone is closed, and a device that never folds never shows it.
public enum PhoneFoldSplit {
    static let key = "phone-split-at-fold"
    static let seenKey = "phone-fold-seen"

    public static func saved(in defaults: UserDefaults = .standard) -> Bool {
        defaults.object(forKey: key) as? Bool ?? true
    }

    public static func save(_ split: Bool, in defaults: UserDefaults = .standard) {
        defaults.set(split, forKey: key)
    }

    public static func foldSeen(in defaults: UserDefaults = .standard) -> Bool {
        defaults.bool(forKey: seenKey)
    }

    public static func saveFoldSeen(in defaults: UserDefaults = .standard) {
        defaults.set(true, forKey: seenKey)
    }
}

/// The captain's pick "Direction 1: Maximize card, as on the Mac": wherever a side panel shares the window with Home's
/// card, an open iPhone Duo or an iPad on its side, the card's Maximize gives it the window and Restore brings the split
/// back. The choice is this device's own, saved beside its Theme and never sent to the computer, so the card stays
/// maximized from card to card and after a relaunch until Restore. Nothing saved reads as the usual split.
public enum PhoneCardMaximized {
    static let key = "phone-card-maximized"

    public static func saved(in defaults: UserDefaults = .standard) -> Bool {
        defaults.bool(forKey: key)
    }

    public static func save(_ maximized: Bool, in defaults: UserDefaults = .standard) {
        defaults.set(maximized, forKey: key)
    }
}
