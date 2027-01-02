import InfinitaryKit
import SwiftUI

/// Settings → Intelligence on the phone: every account the computer's Intelligence lists, in its order and its words,
/// grouped by the computer it is signed in on, each with its allowance windows and its one verdict. With more than one
/// computer, a pick above shows one computer's accounts at a time, as the computer's tabs do, the first mate's computer
/// first. Signing in, pausing and removing stay on the computer. A saved Codex reset opens for review before use.
struct PhoneIntelligenceView: View {
    let page: PhoneIntelligencePage
    let settings: PhoneSettings
    @State private var expanded: String?
    let back: () -> Void
    /// The computer whose accounts show while the page offers a pick: the first mate's computer until one is chosen.
    @State private var chosen: String?

    private static let pickStop = "intelligence-computers"

    private var shown: [PhoneIntelligencePage.Group] {
        guard page.computers != nil, let first = page.groups.first else { return page.groups }
        return [page.groups.first { $0.id == chosen } ?? first]
    }

    private var stops: [PhoneStop] {
        var stops = page.computers == nil ? [] : [PhoneStop(id: Self.pickStop, step: { step($0) })]
        for group in shown {
            for row in group.rows {
                let id = row.resetKey(in: group.id)
                if let panel = panel(row, group.id) { stops += panel.stops }
                else { stops.append(PhoneStop(id: id)) }
            }
        }
        return stops
    }

    private func panel(_ row: PhoneIntelligencePage.Row, _ group: String) -> ResetPanel? {
        guard settings.canUseSavedReset, let resets = row.resets else { return nil }
        let id = row.resetKey(in: group)
        return ResetPanel(id: id, account: row.id, resets: resets, open: expanded == id,
                          pending: settings.changing.contains(id), toggle: {
            guard !settings.changing.contains(id) else { return }
            if expanded != id { settings.clearResetAnswer(id) }
            expanded = expanded == id ? nil : id
        }, use: {
            guard expanded == id, !settings.changing.contains(id) else { return }
            Task {
                await settings.useSavedReset(row, in: group)
                if expanded == id, settings.resetAnswers[id] != nil { expanded = nil }
            }
        })
    }

    private func leave() {
        if let expanded {
            if !settings.changing.contains(expanded) { self.expanded = nil }
        } else { back() }
    }

    /// The computer one step along, for the left and right arrows; the ends hold, as the pills' do.
    private func step(_ offset: Int) {
        let ids = page.groups.map(\.id)
        guard let at = shown.first.flatMap({ group in ids.firstIndex(of: group.id) }), ids.indices.contains(at + offset)
        else { return }
        chosen = ids[at + offset]
    }

    var body: some View {
        PhoneStopsPage(stops: stops, uncovered: expanded.map { "preview-\($0)" }, disclosure: expanded, back: leave) { ring in
            HStack(alignment: .firstTextBaseline) {
                Text(page.summary).font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary)
                    .accessibilityIdentifier("intelligence-summary")
                Spacer(minLength: PhoneTheme.space3)
                if let asOf = page.asOf {
                    Text(asOf).font(PhoneFont.caption).foregroundStyle(PhoneTheme.muted).accessibilityIdentifier("intelligence-as-of")
                }
            }
            if let name = page.computers {
                PhoneComputerPick(name: name, groups: page.groups, chosen: shown.first?.id) { chosen = $0 }
                    .phoneStop(Self.pickStop, ring)
            }
            ForEach(shown) { group in
                VStack(alignment: .leading, spacing: PhoneTheme.space2) {
                    // The pick names the computer shown, so its group says only why it is away.
                    if page.computers != nil, let note = group.note {
                        Text(note).font(PhoneFont.caption).foregroundStyle(PhoneTheme.warning)
                            .accessibilityIdentifier("intelligence-away-\(group.id)")
                    } else if page.computers == nil, let label = group.label {
                        HStack(alignment: .firstTextBaseline) {
                            PhoneSectionLabel(label)
                            Spacer(minLength: PhoneTheme.space3)
                            if let note = group.note {
                                Text(note).font(PhoneFont.caption).foregroundStyle(PhoneTheme.warning)
                                    .accessibilityIdentifier("intelligence-away-\(group.id)")
                            }
                        }
                    }
                    if let line = group.line {
                        Text(line).font(PhoneFont.caption).foregroundStyle(PhoneTheme.secondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if let empty = group.empty {
                        PhoneNoteLine(empty, color: PhoneTheme.muted)
                    } else {
                        PhoneList {
                            ForEach(group.rows) { row in
                                let id = row.resetKey(in: group.id)
                                PhoneAccountRow(row: row, id: id, ring: ring, panel: panel(row, group.id), result: settings.resetAnswers[id])
                                    .accessibilityElement(children: .contain)
                                    .accessibilityIdentifier("intelligence-account-\(row.id)")
                            }
                        }
                    }
                }
                .accessibilityElement(children: .contain).accessibilityIdentifier("intelligence-group-\(group.id)")
            }
            VStack(alignment: .leading, spacing: PhoneTheme.space2) {
                ForEach(page.marks, id: \.mark) { mark in
                    HStack(alignment: .firstTextBaseline, spacing: PhoneTheme.space2) {
                        PhoneAccountMark(mark: mark.mark)
                        Text(mark.words).font(PhoneFont.caption).foregroundStyle(PhoneTheme.secondary)
                    }
                }
                if let scores = page.scores { PhoneNoteLine(scores).accessibilityIdentifier("intelligence-scores") }
                PhoneNoteLine(page.foot).accessibilityIdentifier("intelligence-foot")
            }
        }
        .onChange(of: showsExpandedRow) { _, visible in
            if !visible { expanded = nil }
        }
        .onDisappear { settings.leftIntelligence(showing: shown.map(\.id)) }
    }

    private var showsExpandedRow: Bool {
        guard settings.canUseSavedReset, let expanded else { return false }
        return shown.contains { group in
            group.rows.contains { $0.resets != nil && $0.resetKey(in: group.id) == expanded }
        }
    }
}

/// The pick between computers, as the computer's tabs are: one segment a computer, the first mate's computer first, and
/// the warn dot on a computer whose accounts wait for a sign-in or that is out of reach, whose segment VoiceOver reads
/// as its name and why.
private struct PhoneComputerPick: View {
    let name: String
    let groups: [PhoneIntelligencePage.Group]
    let chosen: String?
    let choose: (String) -> Void

    var body: some View {
        PhoneSegmentedControl(name: name, segments: groups.map { group -> PhoneSegment in
            let label = group.label ?? group.id
            return .named(label, spoken: group.marked ?? label, identifier: "intelligence-computer-\(group.id)")
        }, selected: groups.firstIndex { $0.id == chosen }) { index in choose(groups[index].id) }
            .overlay { marks }
            .accessibilityIdentifier("intelligence-computers")
    }

    /// Apple's segments share the control's width equally, so each dot sits in its segment's top trailing corner.
    private var marks: some View {
        GeometryReader { box in
            let width = box.size.width / CGFloat(max(groups.count, 1))
            ForEach(Array(groups.enumerated()), id: \.element.id) { index, group in
                if group.marked != nil {
                    Circle().fill(PhoneTheme.warning).frame(width: 6, height: 6)
                        .position(x: width * CGFloat(index + 1) - 9, y: 8)
                }
            }
        }
        .allowsHitTesting(false).accessibilityHidden(true)
    }
}

/// A mark beside an account's name: the crew's preferred account in the accent, the first mate's as a small tag.
private struct PhoneAccountMark: View {
    let mark: String
    var body: some View {
        if mark.count == 1 {
            Text(mark).font(PhoneFont.callout).foregroundStyle(PhoneTheme.accent)
        } else {
            Text(mark).font(PhoneFont.caption).foregroundStyle(PhoneTheme.secondary)
                .padding(.horizontal, 6).padding(.vertical, 2)
                .overlay { Capsule().strokeBorder(PhoneTheme.line) }
        }
    }
}

private struct PhoneAccountRow: View {
    let row: PhoneIntelligencePage.Row
    let id: String
    let ring: PhoneStopRing
    let panel: ResetPanel?
    let result: PhoneIntelligencePage.StateLine?
    @State private var slow = false

    var body: some View {
        if panel == nil { account.phoneStop(id, ring) }
        else { account.modifier(PhoneSlowly(waiting: panel?.pending == true, slow: $slow)) }
    }

    private var account: some View {
        HStack(alignment: .top, spacing: PhoneTheme.space3) {
            if let seat = row.group { PhoneOneActiveRail(seat: seat).accessibilityIdentifier("intelligence-stop-\(row.id)") }
            facts
        }
        // The rail fills the row's height, so the row takes its facts' own height first.
        .fixedSize(horizontal: false, vertical: true)
        .padding(.horizontal, PhoneTheme.space4).padding(.vertical, PhoneTheme.space3)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// A row after the first of a one-at-a-time group names its provider dimmed, and one not in use is dimmed.
    private var facts: some View {
        VStack(alignment: .leading, spacing: PhoneTheme.space2) {
            HStack(alignment: .firstTextBaseline, spacing: PhoneTheme.space2) {
                PhoneDot(tone: row.dot).alignmentGuide(.firstTextBaseline) { $0[.bottom] + 3 }
                Text(row.provider).font(PhoneFont.body)
                    .foregroundStyle(row.group.map { $0.place != "first" } == true ? PhoneTheme.muted : PhoneTheme.text)
                ForEach(row.marks, id: \.self) { mark in PhoneAccountMark(mark: mark) }
                Spacer(minLength: PhoneTheme.space2)
                if let score = row.score { PhoneAccountScore(score: score).accessibilityIdentifier("intelligence-score-\(row.id)") } else { verdict }
            }
            if let caption = row.group?.caption {
                Text(caption).font(PhoneFont.caption).foregroundStyle(PhoneTheme.muted)
                    .accessibilityIdentifier("intelligence-caption-\(row.id)")
            }
            Group {
                Text(PhoneWords.row([row.name, row.sub].filter { !$0.isEmpty }).joined())
                    .font(PhoneFont.caption).foregroundStyle(PhoneTheme.secondary).lineLimit(2)
                ForEach(row.meters) { meter in PhoneAllowanceMeter(meter: meter) }
            }
            .opacity(row.group?.dimmed == true ? 0.62 : 1)
            if row.score != nil { verdict }
            if let state = row.state {
                Text(state.text).font(PhoneFont.callout).foregroundStyle(state.danger ? PhoneTheme.danger : PhoneTheme.secondary)
                    .fixedSize(horizontal: false, vertical: true).accessibilityIdentifier("intelligence-state-\(row.id)")
            }
            if let panel { panel.body(ring, slow: slow) }
            else if let resets = row.resets {
                Text(resets.line).font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary)
            }
            if let result {
                Text(result.text).font(PhoneFont.callout).foregroundStyle(result.danger ? PhoneTheme.danger : PhoneTheme.secondary)
                    .accessibilityIdentifier("intelligence-reset-result")
            }
            if let signIn = row.signIn {
                Text(signIn).font(PhoneFont.callout).foregroundStyle(PhoneTheme.text)
                    .fixedSize(horizontal: false, vertical: true).accessibilityIdentifier("intelligence-sign-in-\(row.id)")
            }
        }
    }

    /// The score takes the verdict's place at the name's end, and the verdict then follows the allowances it is about.
    @ViewBuilder private var verdict: some View {
        if let verdict = row.verdict {
            Text(verdict.text).font(PhoneFont.caption).foregroundStyle(Self.tone(verdict.tone))
                .multilineTextAlignment(row.score == nil ? .trailing : .leading)
                .accessibilityIdentifier("intelligence-verdict-\(row.id)")
        }
    }

    static func tone(_ tone: String) -> Color {
        switch tone {
        case "ok": PhoneTheme.ok
        case "warn": PhoneTheme.warning
        case "danger": PhoneTheme.danger
        default: PhoneTheme.secondary
        }
    }
}

@MainActor private struct ResetPanel {
    let id: String
    let account: String
    let resets: PhoneIntelligencePage.Resets
    let open: Bool
    let pending: Bool
    let toggle: () -> Void
    let use: () -> Void

    var stops: [PhoneStop] {
        var stops = [PhoneStop(id: id, press: toggle)]
        if open {
            stops.append(PhoneStop(id: "use-\(id)", press: use))
            stops.append(PhoneStop(id: "cancel-\(id)", press: toggle))
        }
        return stops
    }

    @ViewBuilder func body(_ ring: PhoneStopRing, slow: Bool) -> some View {
        Button(action: toggle) {
            HStack(spacing: PhoneTheme.space2) {
                Text(resets.line).multilineTextAlignment(.leading)
                Spacer(minLength: 0)
                if slow && !open { PhoneTurningRing() }
                else { PhoneFoldMark(open: open).font(PhoneFont.caption).accessibilityHidden(true) }
            }
            .font(PhoneFont.callout).foregroundStyle(PhoneTheme.accent)
            .frame(minHeight: 44).contentShape(Rectangle())
        }
        .buttonStyle(.plain).disabled(pending).phoneStop(id, ring, outset: PhoneTheme.space2 / 2)
        .accessibilityIdentifier("intelligence-resets-\(account)")
        if open {
            VStack(alignment: .leading, spacing: PhoneTheme.space3) {
                ForEach(resets.items.indices, id: \.self) { index in
                    let item = resets.items[index]
                    HStack(alignment: .firstTextBaseline, spacing: PhoneTheme.space2) {
                        Text(item.name)
                        Spacer(minLength: 0)
                        if let expiry = item.expiry {
                            Text(expiry).foregroundStyle(PhoneTheme.secondary).multilineTextAlignment(.trailing)
                        }
                    }
                    .accessibilityElement(children: .combine)
                }
                Text(resets.warning)
                if let note = resets.note { Text(note).foregroundStyle(PhoneTheme.secondary) }
                PhoneChoiceRow {
                    Button(action: use) {
                        Text(PhoneMessages.settingsSubscriptionsMenuUseReset())
                            .opacity(slow ? 0 : 1).overlay { if slow { PhoneTurningRing() } }
                    }
                    .buttonStyle(PhoneChoiceStyle(.secondary)).phoneStop("use-\(id)", ring)
                    .accessibilityIdentifier("intelligence-reset-use")
                    Button(action: toggle) {
                        Text(PhoneMessages.settingsSubscriptionsResetSlotsCancel())
                            .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain).foregroundStyle(PhoneTheme.secondary)
                    .phoneStop("cancel-\(id)", ring, outset: PhoneTheme.space2 / 2)
                    .accessibilityIdentifier("intelligence-reset-cancel")
                }
                .disabled(pending)
            }
            .opacity(slow ? 0.55 : 1)
            .font(PhoneFont.callout).foregroundStyle(PhoneTheme.text).id("preview-\(id)")
        }
    }
}

/// An account's score at the end of its name's line, with "next" above the one a new task gets. VoiceOver reads what
/// the figure means.
private struct PhoneAccountScore: View {
    let score: PhoneIntelligencePage.Score

    var body: some View {
        VStack(alignment: .trailing, spacing: 0) {
            if let next = score.next { Text(next).font(PhoneFont.caption).foregroundStyle(PhoneTheme.accent) }
            Text(score.text).font(PhoneFont.figure).fontWeight(score.next == nil ? .regular : .semibold)
                .foregroundStyle(score.tone == "next" ? PhoneTheme.text : score.tone == "ranked" ? PhoneTheme.secondary : PhoneTheme.muted)
        }
        .fixedSize()
        // The figure keeps the name's line, and the word above it takes some of the row's own padding, so the row's
        // first line stays near its top.
        .alignmentGuide(.firstTextBaseline) { $0[.lastTextBaseline] }
        .padding(.top, score.next == nil ? 0 : -PhoneTheme.space2)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(score.label)
    }
}

/// An account's stop on its provider's rail, as the computer draws it (design skill `OneAtATime.prompt.md`): lit in
/// the accent for the account in use, hollow for another, and the rail running through the row's padding and the
/// list's hairline to the next row's stop. It only shows; switching stays on the computer.
private struct PhoneOneActiveRail: View {
    let seat: PhoneIntelligencePage.Seat

    var body: some View {
        VStack(spacing: 0) {
            Rectangle().fill(seat.place == "first" ? Color.clear : PhoneTheme.lineStrong)
                .frame(width: 2, height: PhoneTheme.space3 + 4)
            Circle()
                .strokeBorder(seat.inUse ? PhoneTheme.accent : PhoneTheme.muted, lineWidth: 2)
                .background(Circle().fill(seat.inUse ? PhoneTheme.accent : PhoneTheme.panel))
                .frame(width: 14, height: 14)
                .background(Circle().fill(seat.inUse ? PhoneTheme.accentDim : Color.clear).frame(width: 20, height: 20))
            Rectangle().fill(seat.place == "last" ? Color.clear : PhoneTheme.lineStrong)
                .frame(width: 2).frame(maxHeight: .infinity)
        }
        .frame(width: 20)
        .padding(.top, -(PhoneTheme.space3 + 1)).padding(.bottom, -PhoneTheme.space3)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(seat.stop)
    }
}

/// One allowance window, as the computer's micro meter: its name, how much is left as a bar and a number, where the
/// reset clock stands as a tick on the bar, and when it resets. The colors are the computer's own tones.
private struct PhoneAllowanceMeter: View {
    let meter: PhoneIntelligencePage.Meter
    @ScaledMetric(relativeTo: .caption) private var nameColumn: CGFloat = 64

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: PhoneTheme.space2) {
            // The name wraps and is never cut: "session (Gemini)" and "session (Claude, GPT)" differ only past the column's width.
            Text(meter.label).font(PhoneFont.caption).foregroundStyle(PhoneTheme.secondary)
                .fixedSize(horizontal: false, vertical: true)
                // Past twice its width the column would leave the bar no room on a narrow phone.
                .frame(width: min(nameColumn, 128), alignment: .leading)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: PhoneTheme.space2) {
                    GeometryReader { box in
                        ZStack(alignment: .leading) {
                            Capsule().fill(PhoneTheme.line)
                            Capsule().fill(Self.bar(meter.bar)).frame(width: box.size.width * meter.fill / 100)
                            if let clock = meter.clock {
                                Rectangle().fill(PhoneTheme.text).frame(width: 1.5, height: 8)
                                    .offset(x: min(box.size.width - 1.5, box.size.width * clock / 100))
                            }
                        }
                        .frame(height: box.size.height)
                    }
                    .frame(height: 4).frame(height: 8)
                    Text(meter.text).font(PhoneFont.data).foregroundStyle(Self.figure(meter.figure))
                        .frame(width: 40, alignment: .trailing)
                }
                if let reset = meter.reset {
                    Text(reset).font(PhoneFont.caption).foregroundStyle(PhoneTheme.muted)
                }
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel([meter.label, meter.text, meter.reset].compactMap { $0 }.joined(separator: ", "))
        .accessibilityIdentifier("intelligence-meter-\(meter.id)")
    }

    static func bar(_ token: String) -> Color {
        switch token {
        case "warn": PhoneTheme.warning
        case "accent": PhoneTheme.accent
        case "ok": PhoneTheme.ok
        case "danger": PhoneTheme.danger
        default: PhoneTheme.idle
        }
    }

    static func figure(_ token: String) -> Color {
        switch token {
        case "fg-1": PhoneTheme.text
        case "warn": PhoneTheme.warning
        case "danger": PhoneTheme.danger
        default: PhoneTheme.muted
        }
    }
}
