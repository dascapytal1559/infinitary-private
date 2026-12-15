import InfinitaryKit
import SwiftUI

/// Settings → Knowledge (docs/ios.md): the computer's own knowledge browser, the Knowledge panel's card view, filling
/// the sheet. It reads only; rules are changed by asking the first mate.
struct PhoneKnowledgePage: View {
    let host: PanelWebHost
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        VStack(spacing: 0) {
            switch host.stand {
            case .couldNotOpen(let failure):
                line(PhonePanelWords.couldNotOpen(failure))
            case .unresponsive:
                line(PhonePanelWords.unresponsive)
                Button(PhonePanelWords.retry, action: host.retry).buttonStyle(PhoneChoiceStyle(.secondary))
            default:
                PanelWebView(host: host, theme: scheme == .dark ? "dark" : "light")
                    .id(host.generation)
                    .opacity(host.stand != .drawn ? 0 : 1)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("phone-knowledge")
    }

    private func line(_ words: String) -> some View {
        Text(words).font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary)
            .fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity, alignment: .leading)
            .padding(PhoneTheme.space3)
    }
}
