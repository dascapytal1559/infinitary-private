import InfinitaryKit
import SwiftUI

/// Settings → Programs on the phone (docs/programs-list.md): every program the person's computers run, read only, in
/// the computer's words. What there is to look at comes first, then each computer's own; a row is always two lines
/// and opens the program's page.
struct PhoneProgramsView: View {
    let page: PhoneProgramsPage
    let settings: PhoneSettings
    let open: (String) -> Void
    let back: () -> Void

    var body: some View {
        PhoneListPage(name: "programs", entry: "program", find: page.find,
                      finding: Binding(get: { settings.programsFind }, set: { settings.findPrograms($0) }),
                      status: page.status, groups: page.groups, empty: page.empty, held: settings.refreshingPrograms,
                      open: open, back: back) { row in PhoneListLines(row: row) }
    }
}

/// One program: what it is doing, why it is one to look at, and the computer's facts about it, to read or copy. Asking
/// the first mate about it is the page's one choice; stopping it is done on its computer.
struct PhoneProgramView: View {
    let page: PhoneProgramPage
    let back: () -> Void
    @Environment(PhoneMessageContext.self) private var messageContext

    var body: some View {
        PhoneStopsPage(stops: [PhoneStop(id: "ask", press: ask)], back: back) { ring in
            VStack(alignment: .leading, spacing: PhoneTheme.space2) {
                PhonePageName(page.title)
                HStack(alignment: .firstTextBaseline, spacing: PhoneTheme.space2) {
                    PhoneEntryMark(mark: page.mark).alignmentGuide(.firstTextBaseline) { $0[.bottom] + 2 }
                    Text(page.state).font(PhoneFont.callout).foregroundStyle(PhoneTheme.text)
                        .fixedSize(horizontal: false, vertical: true).accessibilityIdentifier("program-state")
                }
                ForEach(page.reasons, id: \.self) { reason in PhoneNoteLine(reason, color: PhoneTheme.warningWords) }
            }
            if !page.facts.isEmpty { PhoneFacts(facts: page.facts, name: "program") }
            PhoneChoiceRow {
                Button(page.ask.label, action: ask).buttonStyle(PhoneChoiceStyle(.secondary))
                    .phoneStop("ask", ring).accessibilityIdentifier("program-ask")
            }
        }
    }

    private func ask() { messageContext.draft = page.ask.draft }
}

/// The title row's Refresh: a ring turns in its place while a newer reading is on its way.
struct PhoneProgramsRefresh: View {
    let words: String
    let settings: PhoneSettings
    @State private var slow = false

    var body: some View {
        Button { Task { await settings.askPrograms(pressed: true) } } label: {
            ZStack {
                if slow { PhoneTurningRing() } else { PhoneSymbol.refresh.image.resizable().frame(width: 20, height: 20) }
            }
            .frame(width: 44, height: 44).contentShape(Rectangle())
        }
        .disabled(!settings.asksPrograms)
        .keyboardShortcut("r", modifiers: .command)
        .accessibilityLabel(words).accessibilityIdentifier("programs-refresh")
        .modifier(PhoneSlowly(waiting: settings.readingPrograms, slow: $slow))
    }
}

/// A ring that turns while something is on its way, and breathes instead under reduced motion.
private struct PhoneTurningRing: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        TimelineView(.animation) { time in
            let turns = time.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 1)
            Circle().trim(from: 0, to: reduceMotion ? 1 : 0.75)
                .stroke(PhoneTheme.accent, style: StrokeStyle(lineWidth: 1.5, lineCap: .round))
                .rotationEffect(.degrees(reduceMotion ? 0 : turns * 360))
                .opacity(reduceMotion ? 0.65 + 0.35 * cos(turns * 2 * .pi) : 1)
        }
        .frame(width: 16, height: 16).accessibilityHidden(true)
    }
}
