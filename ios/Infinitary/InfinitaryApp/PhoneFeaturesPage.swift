import InfinitaryKit
import SwiftUI

/// Settings → Features on the phone (FORK.md): what the computer's build has that upstream does not, by area as the
/// desktop draws it, the superseded ones greyed out at the bottom, one line each, with the computer's stars. A feature
/// opens to its own page with its words, why the fork has it, and its star, which sets the computer's.
struct PhoneFeaturesView: View {
    let page: PhoneFeaturesPage
    let settings: PhoneSettings
    let open: (String) -> Void
    let back: () -> Void

    var body: some View {
        PhoneListPage(name: "fork", entry: "fork-feature", find: page.find,
                      finding: Binding(get: { settings.featuresFind }, set: { settings.findFeatures($0) }),
                      groups: page.listed, empty: page.noMatch, open: open, back: back) { feature in
            let quiet = page.listed.first { $0.rows.contains(feature) }?.quiet == true
            HStack(alignment: .center, spacing: PhoneTheme.space2) {
                Text(feature.name).font(PhoneFont.body).foregroundStyle(quiet ? PhoneTheme.muted : PhoneTheme.text)
                    .lineLimit(1)
                Spacer(minLength: PhoneTheme.space2)
                if feature.starred == true {
                    PhoneSymbol.starred.image.resizable().frame(width: 14, height: 14).foregroundStyle(PhoneTheme.accent)
                        .accessibilityLabel(PhoneMessages.settingsForkStarred())
                }
            }
            .modifier(PhoneForkWords())
        }
    }
}

/// One feature: its area, what it does and why the fork has it, in FORK.md's own words. Asking the first mate about it
/// and starring it are the page's choices; a computer that sends no stars offers no star.
struct PhoneFeatureView: View {
    let page: PhoneFeaturePage
    let settings: PhoneSettings
    let back: () -> Void
    @Environment(PhoneMessageContext.self) private var messageContext

    private var on: Bool { page.starred == true }
    private var busy: Bool { !settings.canChange || settings.changing.contains(page.id) }

    private var stops: [PhoneStop] {
        [PhoneStop(id: "ask", press: ask)] + (page.starred == nil ? [] : [PhoneStop(id: "star", press: toggle)])
    }

    var body: some View {
        PhoneStopsPage(stops: stops, back: back) { ring in
            VStack(alignment: .leading, spacing: PhoneTheme.space2) {
                PhonePageName(page.title)
                Text(page.state).font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary)
                    .accessibilityIdentifier("fork-feature-area")
            }
            .modifier(PhoneForkWords())
            Text(Self.sentence(page.words)).font(PhoneFont.callout).foregroundStyle(PhoneTheme.text)
                .fixedSize(horizontal: false, vertical: true).modifier(PhoneForkWords())
                .accessibilityIdentifier("fork-feature-words")
            if let why = page.why {
                VStack(alignment: .leading, spacing: PhoneTheme.space2) {
                    PhoneSectionLabel(why.title)
                    Text(Self.sentence(why.words)).font(PhoneFont.callout).foregroundStyle(PhoneTheme.text)
                        .fixedSize(horizontal: false, vertical: true).modifier(PhoneForkWords())
                        .accessibilityIdentifier("fork-feature-why")
                }
            }
            PhoneChoiceRow {
                Button(page.ask.label, action: ask).buttonStyle(PhoneChoiceStyle(.secondary))
                    .phoneStop("ask", ring).accessibilityIdentifier("fork-feature-ask")
                if page.starred != nil {
                    Button(action: toggle) {
                        (on ? PhoneSymbol.starred : .star).image.resizable().frame(width: 18, height: 18)
                            .foregroundStyle(on ? PhoneTheme.accent : PhoneTheme.secondary)
                            .frame(width: 44, height: 44).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain).disabled(busy).phoneStop("star", ring)
                    .accessibilityLabel(on ? PhoneMessages.settingsForkUnstar(name: page.title) : PhoneMessages.settingsForkStar(name: page.title))
                    .accessibilityAddTraits(on ? .isSelected : [])
                    .accessibilityIdentifier("fork-star-\(page.title)")
                }
            }
            PhoneProblemLine(problem: settings.problem)
        }
    }

    private func ask() { messageContext.draft = page.ask.draft }

    private func toggle() {
        guard !busy else { return }
        Task { await settings.setStar(page, on: !on) }
    }

    /// `code` spans are the only markup FORK.md's sentences keep.
    static func sentence(_ words: String) -> AttributedString {
        words.split(separator: "`", omittingEmptySubsequences: false).enumerated().reduce(into: AttributedString()) { line, part in
            var run = AttributedString(part.element)
            if part.offset % 2 == 1 { run.font = PhoneFont.data }
            line += run
        }
    }
}

/// FORK.md is written in English whatever language the phone speaks, so its words read left to right in English type.
private struct PhoneForkWords: ViewModifier {
    func body(content: Content) -> some View {
        content.environment(\.layoutDirection, .leftToRight).typesettingLanguage(Locale.Language(identifier: "en"))
    }
}
