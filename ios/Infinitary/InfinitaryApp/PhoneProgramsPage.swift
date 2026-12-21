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
    @FocusState private var finding: Bool

    private var stops: [PhoneStop] {
        (page.find == nil ? [] : [PhoneStop(id: "find", press: { finding = true })])
            + page.groups.flatMap { group in group.rows.map { row in PhoneStop(id: row.id, press: { open(row.id) }) } }
    }

    var body: some View {
        // The list a Refresh holds takes no keys either; Esc then goes back through the title row's own.
        PhoneStopsPage(stops: stops, active: !finding && !settings.refreshingPrograms, inset: PhoneTheme.space4,
                       spacing: PhoneTheme.space3, back: back) { ring in
            VStack(alignment: .leading, spacing: PhoneTheme.space2) {
                if let find = page.find {
                    TextField(find, text: Binding(get: { settings.programsFind }, set: { settings.findPrograms($0) }))
                        .textFieldStyle(.phone).focused($finding)
                        .autocorrectionDisabled().textInputAutocapitalization(.never).submitLabel(.search)
                        .onKeyPress(.escape) { finding = false; return .handled }
                        .onKeyPress(.downArrow) { finding = false; return .handled }
                        .phoneStop("find", ring)
                        .accessibilityLabel(find).accessibilityIdentifier("programs-find")
                }
                // Its line is kept while it is empty, so the list under it never moves up and down.
                Text(page.status.isEmpty ? " " : page.status).font(PhoneFont.caption).foregroundStyle(PhoneTheme.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityHidden(page.status.isEmpty).accessibilityIdentifier("programs-status")
            }
            VStack(alignment: .leading, spacing: PhoneTheme.space3) {
                ForEach(page.groups) { group in self.group(group, ring) }
                if let empty = page.empty { PhoneNoteLine(empty).accessibilityIdentifier("programs-empty") }
            }
            .modifier(PhoneHeldView(held: settings.refreshingPrograms))
        }
    }

    private func group(_ group: PhoneProgramsPage.Group, _ ring: PhoneStopRing) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .firstTextBaseline, spacing: PhoneTheme.space2) {
                Text(group.label).font(PhoneFont.caption.weight(.medium))
                Text(group.count).font(PhoneFont.micro)
            }
            .foregroundStyle(PhoneTheme.secondary)
            .accessibilityElement(children: .combine).accessibilityAddTraits(.isHeader)
            .accessibilityIdentifier("programs-\(group.id)")
            ForEach(group.rows) { row in
                // VoiceOver presses a button through a view that takes no touches, so a held list turns the press away here.
                Button { if !settings.refreshingPrograms { open(row.id) } } label: { label(row) }
                    .buttonStyle(PhoneRowStyle()).phoneStop(row.id, ring)
                    .accessibilityIdentifier("program-\(row.id)")
            }
            if let note = group.note {
                Text(note).font(PhoneFont.caption).foregroundStyle(PhoneTheme.secondary)
                    .fixedSize(horizontal: false, vertical: true).padding(.top, PhoneTheme.space2)
            }
        }
    }

    private func label(_ row: PhoneProgramsPage.Row) -> some View {
        HStack(alignment: .center, spacing: PhoneTheme.space2) {
            PhoneProgramMark(mark: row.mark)
            VStack(alignment: .leading, spacing: 2) {
                Text(row.name).font(PhoneFont.body).foregroundStyle(PhoneTheme.text).lineLimit(1)
                ViewThatFits(in: .horizontal) {
                    ForEach(row.lines, id: \.self) { Text($0).lineLimit(1) }
                }
                .font(PhoneFont.caption).foregroundStyle(row.mark == .warn ? PhoneTheme.warningWords : PhoneTheme.secondary)
                // A listener hears the whole line, whatever the width left of it.
                .accessibilityElement(children: .ignore).accessibilityLabel(row.lines.first ?? "")
            }
            Spacer(minLength: 0)
        }
        .padding(.vertical, 6).frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).contentShape(Rectangle())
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
                    PhoneProgramMark(mark: page.mark).alignmentGuide(.firstTextBaseline) { $0[.bottom] + 2 }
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

private extension PhoneTheme {
    /// The warning color for words. In a light look it is near 3:1 on its surfaces, enough for a mark and too faint for
    /// small words, so there it takes in the text color, just enough to pass 4.5:1 in every built-in light theme.
    static let warningWords = Color(uiColor: UIColor { traits in
        let colors = palette(traits)
        guard traits.userInterfaceStyle == .light else { return colors.warning }
        var warning = (r: CGFloat(0), g: CGFloat(0), b: CGFloat(0)), text = warning
        colors.warning.getRed(&warning.r, green: &warning.g, blue: &warning.b, alpha: nil)
        colors.text.getRed(&text.r, green: &text.g, blue: &text.b, alpha: nil)
        func mix(_ from: CGFloat, _ to: CGFloat) -> CGFloat { from + (to - from) * 0.45 }
        return UIColor(red: mix(warning.r, text.r), green: mix(warning.g, text.g), blue: mix(warning.b, text.b), alpha: 1)
    })
}

/// A program's mark: a diamond for one to look at, so it is told by its shape as well as its color, and otherwise the
/// computer's status dot, filled while it runs.
private struct PhoneProgramMark: View {
    let mark: PhoneDotTone

    var body: some View {
        if mark == .warn {
            Rectangle().fill(PhoneTheme.warning).frame(width: 6.5, height: 6.5).rotationEffect(.degrees(45))
                .frame(width: 8, height: 8).accessibilityHidden(true)
        } else {
            PhoneDot(tone: mark)
        }
    }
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

/// What a press holds until its answer: nothing on it can be pressed at once, and it goes faint only when the answer
/// takes longer than an instant.
private struct PhoneHeldView: ViewModifier {
    let held: Bool
    @State private var slow = false

    func body(content: Content) -> some View {
        content.allowsHitTesting(!held).opacity(slow ? 0.45 : 1)
            .modifier(PhoneSlowly(waiting: held, slow: $slow))
    }
}

/// Turns `slow` on once a wait has lasted 100 ms, so a quick answer never flashes.
private struct PhoneSlowly: ViewModifier {
    let waiting: Bool
    @Binding var slow: Bool

    func body(content: Content) -> some View {
        content.task(id: waiting) {
            guard waiting else { slow = false; return }
            try? await Task.sleep(for: .milliseconds(100))
            if !Task.isCancelled { slow = true }
        }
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
