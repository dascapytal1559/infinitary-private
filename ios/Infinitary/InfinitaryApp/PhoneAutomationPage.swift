import InfinitaryKit
import SwiftUI

/// Settings → Automation on the phone: each rule in two lines, its schedule and state in the computer's words, those
/// to look at first. A rule opens to its own page, which keeps its one action; Pause all stays under the list. Making,
/// changing and deleting a rule stay on the computer.
struct PhoneAutomationView: View {
    let page: PhoneAutomationPage
    let settings: PhoneSettings
    let open: (String) -> Void
    let back: () -> Void
    @State private var confirmingPauseAll = false

    private var canPauseAll: Bool { page.pauseAll.enabled && settings.canChange && !settings.changing.contains("pause-all") }

    var body: some View {
        PhoneListPage(name: "automation", entry: "automation-rule", find: page.rules.isEmpty ? nil : page.find,
                      finding: Binding(get: { settings.automationFind }, set: { settings.findAutomation($0) }),
                      warning: page.unreadable, groups: page.listed, empty: page.empty ?? page.noMatch,
                      after: page.rules.isEmpty ? [] : [PhoneStop(id: "pause-all", press: { if canPauseAll { confirmingPauseAll = true } })],
                      open: open, back: back) { row in
            // A paused rule's name goes faint, as its dot does.
            PhoneListLines(row: row, quiet: row.mark == .idle)
        } foot: { ring in
            if !page.rules.isEmpty {
                PhoneChoiceRow {
                    Button(page.pauseAll.label) { confirmingPauseAll = true }
                        .buttonStyle(PhoneChoiceStyle(.secondary)).disabled(!canPauseAll)
                        .phoneStop("pause-all", ring)
                        .accessibilityIdentifier("automation-pause-all")
                }
                .confirmationDialog(page.pauseAll.ask, isPresented: $confirmingPauseAll, titleVisibility: .visible) {
                    Button(page.pauseAll.label) { Task { await settings.pauseAll() } }
                        .accessibilityIdentifier("automation-pause-all-confirm")
                }
            }
            PhoneProblemLine(problem: settings.problem)
            PhoneNoteLine(page.lead)
            PhoneNoteLine(page.foot).accessibilityIdentifier("automation-foot")
        }
    }
}

/// One automation: its state, what it is as the computer lists it, the prompt as the first mate gets it, its one
/// action and what it ran.
struct PhoneRuleView: View {
    let page: PhoneRulePage
    let settings: PhoneSettings
    let review: () -> Void
    let back: () -> Void
    @State private var shownPrompts: Set<Int> = []
    @Environment(\.layoutDirection) private var layoutDirection

    private var stops: [PhoneStop] {
        (page.action.map { action in [PhoneStop(id: "action", press: { act(action) })] } ?? [])
            + page.history.runs.map { run in PhoneStop(id: "run-\(run.id)", press: { toggle(run.id) }) }
    }

    var body: some View {
        PhoneStopsPage(stops: stops, back: back) { ring in
            VStack(alignment: .leading, spacing: PhoneTheme.space2) {
                PhonePageName(page.title)
                HStack(alignment: .firstTextBaseline, spacing: PhoneTheme.space2) {
                    PhoneDot(tone: page.tone).alignmentGuide(.firstTextBaseline) { $0[.bottom] + 2 }
                    Text(page.state).font(PhoneFont.callout).foregroundStyle(PhoneTheme.text)
                        .accessibilityIdentifier("rule-state")
                }
                ForEach(page.notes, id: \.self) { note in PhoneNoteLine(note) }
            }
            PhoneFacts(facts: page.facts, name: "rule")
            if let action = page.action {
                PhoneChoiceRow {
                    Button(action.label) { act(action) }
                        .buttonStyle(PhoneChoiceStyle(action.id == "pause" ? .secondary : .primary))
                        .disabled(!settings.canChange || settings.changing.contains(page.id))
                        .phoneStop("action", ring)
                        .accessibilityIdentifier("rule-\(action.id)")
                }
            }
            PhoneProblemLine(problem: settings.problem)
            VStack(alignment: .leading, spacing: PhoneTheme.space2) {
                PhoneSectionLabel(page.history.title)
                if page.history.runs.isEmpty {
                    if page.history.read {
                        PhoneNoteLine(page.history.empty, color: PhoneTheme.muted).accessibilityIdentifier("rule-history-empty")
                    }
                } else {
                    PhoneList {
                        ForEach(page.history.runs) { run in
                            self.run(run).phoneStop("run-\(run.id)", ring)
                                .accessibilityElement(children: .contain).accessibilityIdentifier("rule-run-\(run.id)")
                        }
                    }
                }
            }
            PhoneNoteLine(page.foot)
        }
    }

    private func run(_ run: PhoneRulePage.Run) -> some View {
        VStack(alignment: .leading, spacing: PhoneTheme.space2 / 2) {
            HStack(alignment: .firstTextBaseline, spacing: PhoneTheme.space2) {
                PhoneDot(tone: run.tone).alignmentGuide(.firstTextBaseline) { $0[.bottom] + 3 }
                Text(run.state).font(PhoneFont.body).foregroundStyle(PhoneTheme.text)
            }
            Text(run.line).font(PhoneFont.caption).foregroundStyle(PhoneTheme.secondary)
            if let note = run.note {
                Text(note).font(PhoneFont.caption).foregroundStyle(PhoneTheme.secondary).fixedSize(horizontal: false, vertical: true)
            }
            if !run.led.isEmpty {
                Text(page.history.ledTo).font(PhoneFont.caption).foregroundStyle(PhoneTheme.muted).padding(.top, 2)
                ForEach(run.led, id: \.self) { led in
                    Text(led).font(PhoneFont.caption).foregroundStyle(PhoneTheme.text).fixedSize(horizontal: false, vertical: true)
                }
            }
            Button { toggle(run.id) } label: {
                HStack(spacing: PhoneTheme.space2) {
                    // The chevron points the way a line reads, so it turns down clockwise left to right and the other way right to left.
                    PhoneSymbol.rowChevron.rotationEffect(.degrees(shownPrompts.contains(run.id) ? (layoutDirection == .rightToLeft ? -90 : 90) : 0))
                    Text(run.promptTitle)
                }
                .font(PhoneFont.caption).foregroundStyle(PhoneTheme.secondary)
                .frame(minHeight: 44, alignment: .leading).contentShape(Rectangle())
            }
            .buttonStyle(.plain).accessibilityIdentifier("rule-run-prompt-\(run.id)")
            if shownPrompts.contains(run.id) {
                Text(run.prompt).font(PhoneFont.data).foregroundStyle(PhoneTheme.text)
                    .fixedSize(horizontal: false, vertical: true).textSelection(.enabled)
                    .padding(PhoneTheme.space3).frame(maxWidth: .infinity, alignment: .leading)
                    .background(PhoneTheme.surface, in: RoundedRectangle(cornerRadius: PhoneTheme.controlRadius))
            }
        }
        .padding(.horizontal, PhoneTheme.space4).padding(.top, PhoneTheme.space3)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func toggle(_ id: Int) {
        if shownPrompts.contains(id) { shownPrompts.remove(id) } else { shownPrompts.insert(id) }
    }

    private func act(_ action: PhoneRuleAction) {
        guard settings.canChange, !settings.changing.contains(page.id) else { return }
        if action.id == "review" { review() }
        else if action.id == "apply", let commit = action.commit { Task { await settings.applyRule(page.id, commit) } }
        else { Task { await settings.setRule(page.id, action.id) } }
    }
}

/// The computer's review before a draft turns on: when it runs, where, its next runs and the prompt the first mate
/// gets, in the review's own words. Turn on saves it through the computer's own action; Back leaves it a draft.
struct PhoneRuleReviewView: View {
    let page: PhoneRulePage
    let review: PhoneRulePage.Review
    let settings: PhoneSettings
    let back: () -> Void
    /// Closes the review alone: once the rule is on its review is gone, so Back would also leave the rule's page.
    let turnedOn: () -> Void

    private var canTurnOn: Bool { review.canTurnOn && settings.canChange && !settings.changing.contains(page.id) }

    var body: some View {
        PhoneStopsPage(stops: [PhoneStop(id: "back", press: back), PhoneStop(id: "turn-on", press: turnOn)], back: back) { ring in
            VStack(alignment: .leading, spacing: PhoneTheme.space2) {
                PhonePageName(review.title)
                Text(page.title).font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary)
                    .fixedSize(horizontal: false, vertical: true).accessibilityIdentifier("review-rule")
            }
            PhoneFacts(facts: review.facts, name: "review")
            PhoneChoiceRow {
                Button(review.back, action: back).buttonStyle(PhoneChoiceStyle(.secondary))
                    .phoneStop("back", ring).accessibilityIdentifier("review-back")
                Button(review.turnOn, action: turnOn).buttonStyle(PhoneChoiceStyle(.primary)).disabled(!canTurnOn)
                    .phoneStop("turn-on", ring).accessibilityIdentifier("review-turn-on")
            }
            PhoneProblemLine(problem: settings.problem)
        }
    }

    private func turnOn() {
        guard canTurnOn else { return }
        Task { if await settings.turnOn() { turnedOn() } }
    }
}
