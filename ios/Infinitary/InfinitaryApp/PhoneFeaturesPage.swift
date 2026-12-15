import InfinitaryKit
import SwiftUI

/// Settings → Features on the phone (FORK.md): what the computer's build has that upstream does not, by area as the
/// desktop draws it, the superseded ones greyed out at the bottom. The stars are this device's own.
struct PhoneFeaturesView: View {
    let areas: [PhoneForkArea]
    let back: () -> Void
    @State private var starred = PhoneForkStars.saved()

    private var stops: [PhoneStop] {
        areas.flatMap { area in
            area.features.map { feature in PhoneStop(id: stop(feature), press: { toggle(feature) }) }
        }
    }

    private func stop(_ feature: PhoneForkArea.Feature) -> String { "fork-feature-\(feature.name)" }

    var body: some View {
        PhoneStopsPage(stops: stops, back: back) { ring in
            // FORK.md is written in English whatever language the phone speaks.
            ForEach(areas) { area in
                VStack(alignment: .leading, spacing: PhoneTheme.space2) {
                    PhoneSectionLabel(area.area)
                    PhoneList {
                        ForEach(area.features) { feature in row(feature, quiet: area.superseded).phoneStop(stop(feature), ring) }
                    }
                }
                .environment(\.layoutDirection, .leftToRight)
                .typesettingLanguage(Locale.Language(identifier: "en"))
                .accessibilityElement(children: .contain).accessibilityIdentifier("fork-area-\(area.area)")
            }
        }
    }

    private func row(_ feature: PhoneForkArea.Feature, quiet: Bool) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 0) {
                Text(feature.name).font(PhoneFont.body).foregroundStyle(quiet ? PhoneTheme.muted : PhoneTheme.text)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier(stop(feature))
                star(feature)
                Spacer(minLength: 0)
            }
            Text(sentence(feature.summary)).font(PhoneFont.caption)
                .foregroundStyle(quiet ? PhoneTheme.muted : PhoneTheme.secondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.horizontal, PhoneTheme.space4).padding(.vertical, PhoneTheme.space3)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func star(_ feature: PhoneForkArea.Feature) -> some View {
        let on = starred.contains(feature.name)
        return Button { toggle(feature) } label: {
            (on ? PhoneSymbol.starred : .star).image.resizable().frame(width: 18, height: 18)
                .foregroundStyle(on ? PhoneTheme.accent : PhoneTheme.muted.opacity(0.5))
                // The touch area is a finger's, without stretching the name's line.
                .frame(width: 44, height: 44).contentShape(Rectangle()).padding(.vertical, -11)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(on ? PhoneMessages.settingsForkUnstar(name: feature.name) : PhoneMessages.settingsForkStar(name: feature.name))
        .accessibilityAddTraits(on ? .isSelected : [])
        .accessibilityIdentifier("fork-star-\(feature.name)")
    }

    private func toggle(_ feature: PhoneForkArea.Feature) { starred = PhoneForkStars.toggle(feature.name) }

    /// `code` spans are the only markup FORK.md's sentences keep.
    private func sentence(_ words: String) -> AttributedString {
        words.split(separator: "`", omittingEmptySubsequences: false).enumerated().reduce(into: AttributedString()) { line, part in
            var run = AttributedString(part.element)
            if part.offset % 2 == 1 { run.font = PhoneFont.data }
            line += run
        }
    }
}
