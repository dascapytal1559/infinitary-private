import InfinitaryKit
import SwiftUI

/// Settings → Appearance → Theme as one group of tiles, as on the computer (INF-6888's part 3): Dark, Light and each
/// built-in color theme under its maker's name, then the person's own under Yours, each a small window in its own
/// colors, drawn whatever the phone wears. A tap applies the pick at once; the arrow keys move it from the group
/// (`PhoneSettingsSheet`).
///
/// Under Device, the System Light/Dark switch turned on (`PhoneThemeFollow`), the tiles take the computer's shape
/// (docs/themes.md, "Following the computer"): a Light theme group, then a Dark theme group, whatever the device's mode,
/// then Yours. A tap sets the pick of the tile's own base. The worn pick's tile is filled and outlined with the accent and
/// the other pick's outlined in the neutral strong line, each with its sun or moon, and Now marks the group of the device's mode.
struct PhoneThemeTiles: View {
    let appearance: PhoneAppearance
    /// The pick the arrow keys move under Device, Dark (`true`) or Light, ringed while the tiles hold focus; nil when
    /// they do not.
    var keyed: Bool?

    var body: some View {
        let own = appearance.ownThemes
        VStack(alignment: .leading, spacing: PhoneTheme.space3) {
            if appearance.following {
                ForEach([false, true], id: \.self) { dark in
                    VStack(alignment: .leading, spacing: PhoneTheme.space2) {
                        heading(dark: dark)
                        grid(PhoneLook.themes.filter { $0.isDark(own: own) == dark })
                    }
                    // Drawn outside the group, so ringing it moves no tile.
                    .overlay {
                        if keyed == dark {
                            RoundedRectangle(cornerRadius: PhoneTheme.controlRadius).strokeBorder(PhoneTheme.accent, lineWidth: 1.5)
                                .padding(-PhoneTheme.space2)
                        }
                    }
                }
            } else {
                grid(PhoneLook.themes)
            }
            if !own.isEmpty {
                Text(PhoneMessages.settingsAppearanceThemeYours()).font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary)
                    .accessibilityAddTraits(.isHeader).accessibilityIdentifier("phone-theme-yours")
                grid(own.map { .own($0.id) })
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("phone-theme")
    }

    /// A pick's heading: its sun or moon, its name and, for the device's own mode, Now.
    private func heading(dark: Bool) -> some View {
        HStack(spacing: PhoneTheme.space2) {
            mark(dark: dark)
            Text(dark ? PhoneMessages.settingsAppearanceThemeDarkPick() : PhoneMessages.settingsAppearanceThemeLightPick())
                .font(PhoneFont.callout).foregroundStyle(PhoneTheme.text)
            if appearance.deviceDark == dark {
                Text(PhoneMessages.settingsAppearanceThemeNow()).font(PhoneFont.mono).foregroundStyle(PhoneTheme.accent)
                    .padding(.horizontal, 6).padding(.vertical, 1)
                    .overlay(Capsule().strokeBorder(PhoneTheme.accent, lineWidth: 1))
                    .accessibilityIdentifier("phone-theme-now")
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
        .accessibilityIdentifier(dark ? "phone-theme-dark-pick" : "phone-theme-light-pick")
    }

    private func mark(dark: Bool) -> some View {
        Image(systemName: dark ? "moon" : "sun.max").font(.caption2).foregroundStyle(PhoneTheme.secondary).accessibilityHidden(true)
    }

    private func grid(_ choices: [PhoneLook]) -> some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 96), spacing: PhoneTheme.space2)], spacing: PhoneTheme.space2) {
            ForEach(choices, id: \.self) { choice in
                let state = state(choice), marks = marks(choice)
                Button { appearance.choose(choice) } label: {
                    VStack(alignment: .leading, spacing: PhoneTheme.space2) {
                        swatch(choice)
                        HStack(alignment: .firstTextBaseline, spacing: 4) {
                            Text(words(choice)).font(PhoneFont.caption).lineLimit(2).multilineTextAlignment(.leading)
                                .foregroundStyle(state != nil ? PhoneTheme.text : PhoneTheme.secondary)
                                .frame(maxWidth: .infinity, alignment: .leading)
                            ForEach(marks, id: \.self) { mark(dark: $0) }
                        }
                    }
                    .padding(PhoneTheme.space2)
                    .frame(maxHeight: .infinity, alignment: .top)
                    .background(state == .worn ? PhoneTheme.accentDim : .clear, in: .rect(cornerRadius: PhoneTheme.controlRadius))
                    .overlay(RoundedRectangle(cornerRadius: PhoneTheme.controlRadius)
                        .strokeBorder(state == .worn ? PhoneTheme.accent : state == .picked ? PhoneTheme.lineStrong : PhoneTheme.line,
                                      lineWidth: 1))
                    .contentShape(.rect(cornerRadius: PhoneTheme.controlRadius))
                }
                .buttonStyle(.plain)
                .accessibilityLabel(spoken(choice, marks: marks))
                .accessibilityAddTraits(state != nil ? .isSelected : [])
                .accessibilityIdentifier("phone-theme-\(choice.rawValue)")
            }
        }
    }

    private enum TileState { case worn, picked }

    /// Under Device, the picks a tile holds, Light's first; otherwise none.
    private func marks(_ choice: PhoneLook) -> [Bool] {
        guard appearance.following else { return [] }
        return [false, true].filter { appearance.picks.worn(dark: $0) == choice }
    }

    /// Filled and lit is what the window wears; outlined in the neutral line is the pick waiting for the other mode.
    private func state(_ choice: PhoneLook) -> TileState? {
        guard appearance.following else { return choice == appearance.look ? .worn : nil }
        let marks = marks(choice)
        return marks.contains(appearance.deviceDark) ? .worn : marks.isEmpty ? nil : .picked
    }

    /// A tile's spoken name, saying which pick it is, as the computer's tiles say it.
    private func spoken(_ choice: PhoneLook, marks: [Bool]) -> String {
        let name = words(choice)
        switch marks {
        case [false, true]: return PhoneMessages.settingsAppearanceThemeBothPicks(name: name)
        case [false]: return PhoneMessages.settingsAppearanceThemeIsLightPick(name: name)
        case [true]: return PhoneMessages.settingsAppearanceThemeIsDarkPick(name: name)
        default: return name
        }
    }

    /// An own theme under the name the person gave it, as this list carries it.
    private func words(_ choice: PhoneLook) -> String {
        if case .own(let id) = choice, let theme = appearance.ownThemes.first(where: { $0.id == id }) { return theme.name }
        return choice.words
    }

    @ViewBuilder private func swatch(_ choice: PhoneLook) -> some View {
        switch choice {
        case .device, .dark: window(.dark).clipShape(.rect(cornerRadius: 6))
        case .light: window(.light).clipShape(.rect(cornerRadius: 6))
        case .theme(let theme): window(theme.palette).clipShape(.rect(cornerRadius: 6))
        case .own(let id): window(PhoneOwnPalettes.entry(id: id)?.palette ?? .dark).clipShape(.rect(cornerRadius: 6))
        }
    }

    /// The window's background, a card with a line of words, and the calm, working and person's colors.
    private func window(_ palette: PhonePalette) -> some View {
        HStack(spacing: 4) {
            Capsule().fill(Color(uiColor: palette.text)).frame(height: 3)
            Circle().fill(Color(uiColor: palette.accent)).frame(width: 8, height: 8)
            Circle().fill(Color(uiColor: palette.hot)).frame(width: 8, height: 8)
            Circle().fill(Color(uiColor: palette.captain)).frame(width: 8, height: 8)
        }
        .padding(.horizontal, 6).padding(.vertical, 5)
        .background(Color(uiColor: palette.surface), in: .rect(cornerRadius: 4))
        .padding(6)
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .bottom)
        .background(Color(uiColor: palette.background))
        .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(Color(uiColor: palette.line), lineWidth: 1))
    }
}

/// The System Light/Dark switch above the tiles, in the computer's words: on, the phone wears its light pick while the
/// device is in Light and its dark pick while it is in Dark, and the line under it says which the device is in now.
struct PhoneThemeFollow: View {
    let appearance: PhoneAppearance

    var body: some View {
        HStack(alignment: .top, spacing: PhoneTheme.space3) {
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: PhoneTheme.space2) {
                    Text(PhoneMessages.settingsAppearanceFollowSystem()).font(PhoneFont.body).foregroundStyle(PhoneTheme.text)
                    PhoneMark(words: PhoneMessages.settingsForkBadge()).accessibilityIdentifier("phone-theme-follow-fork")
                }
                Text(PhoneMessages.settingsAppearanceFollowDescription() + " " + (appearance.deviceDark
                    ? PhoneMessages.settingsAppearanceFollowNowDark() : PhoneMessages.settingsAppearanceFollowNowLight()))
                    .font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
            Toggle(PhoneMessages.settingsAppearanceFollowSystem(),
                   isOn: Binding(get: { appearance.following }, set: { appearance.follow($0) }))
                .labelsHidden().tint(PhoneTheme.accent)
                .accessibilityIdentifier("phone-theme-follow")
        }
    }
}
