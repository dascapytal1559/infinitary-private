import InfinitaryKit
import SwiftUI

/// Settings → Runbooks on the phone: the crew's guidance, yours, built in and each project's own, one line each with
/// Off at its end for one turned off. A runbook opens to its own page, which keeps the computer's switch and Apply.
/// Writing a runbook and opening its folder need the computer and stay there.
struct PhoneRunbooksView: View {
    let page: PhoneRunbooksPage
    let settings: PhoneSettings
    let open: (String) -> Void
    let back: () -> Void

    var body: some View {
        PhoneListPage(name: "runbooks", entry: "runbook-row", find: page.find,
                      finding: Binding(get: { settings.runbooksFind }, set: { settings.findRunbooks($0) }),
                      groups: page.listed, empty: page.noMatch, open: open, back: back) { book in
            HStack(alignment: .center, spacing: PhoneTheme.space2) {
                PhoneEntryMark(mark: book.mark)
                Text(book.name).font(PhoneFont.body).foregroundStyle(book.enabled ? PhoneTheme.text : PhoneTheme.muted)
                    .lineLimit(1)
                Spacer(minLength: PhoneTheme.space2)
                if let end = book.end { Text(end).font(PhoneFont.caption).foregroundStyle(PhoneTheme.muted) }
            }
        } foot: { _ in
            VStack(alignment: .leading, spacing: PhoneTheme.space3) {
                PhoneNoteLine(page.lead)
                PhoneNoteLine(page.foot).accessibilityIdentifier("runbooks-foot")
            }
            .padding(.top, PhoneTheme.space3)
        }
    }
}

/// One runbook: whether it is on, with the computer's switch beside it, what it is for, where a project's comes from,
/// Apply beside a project runbook's waiting change, and Update, Turn back on and Remove on an added one.
struct PhoneRunbookView: View {
    let book: PhoneRunbooksPage.Book
    let settings: PhoneSettings
    let back: () -> Void
    @State private var asking: Asked?

    private struct Asked { let press: PhoneRunbooksPage.Press; let ask: PhoneRunbooksPage.Press.Ask }

    private var busy: Bool { !settings.canChange || settings.changing.contains(book.id) }

    private var stops: [PhoneStop] {
        [PhoneStop(id: "switch", press: { set(!book.enabled) })]
            + (book.apply.map { apply in [PhoneStop(id: "apply", press: { applyChange(apply) })] } ?? [])
            + (book.presses ?? []).map { press in PhoneStop(id: press.kind.rawValue, press: { pressAdded(press) }) }
    }

    var body: some View {
        PhoneStopsPage(stops: stops, back: back) { ring in
            VStack(alignment: .leading, spacing: PhoneTheme.space2) {
                PhonePageName(book.name)
                PhoneEntryState(mark: book.mark, state: book.state, id: "runbook-state") {
                    Toggle(book.name, isOn: Binding(get: { book.enabled }, set: { set($0) }))
                        .labelsHidden().tint(PhoneTheme.accent).disabled(busy)
                        .phoneStop("switch", ring)
                        .accessibilityIdentifier("runbook-\(book.id)")
                }
                .frame(minHeight: 44)
                if let error = book.error {
                    PhoneNoteLine(error, color: PhoneTheme.warningWords).accessibilityIdentifier("runbook-error-\(book.id)")
                }
            }
            if !book.description.isEmpty { PhoneNoteLine(book.description, color: PhoneTheme.text) }
            if book.from != nil || !(book.notes ?? []).isEmpty {
                VStack(alignment: .leading, spacing: PhoneTheme.space2) {
                    if let from = book.from {
                        PhoneNoteLine(from).accessibilityIdentifier("runbook-from-\(book.id)")
                    }
                    ForEach(Array((book.notes ?? []).enumerated()), id: \.offset) { _, note in PhoneNoteLine(note) }
                }
            }
            if let apply = book.apply {
                PhoneChoiceRow {
                    Button(apply.label) { applyChange(apply) }
                        .buttonStyle(PhoneChoiceStyle(.primary)).disabled(busy)
                        .phoneStop("apply", ring)
                        .accessibilityIdentifier("runbook-apply-\(book.id)")
                }
            }
            if let presses = book.presses, !presses.isEmpty {
                PhoneChoiceRow {
                    ForEach(presses, id: \.kind) { press in
                        Button(press.label) { pressAdded(press) }
                            .buttonStyle(PhoneChoiceStyle(press.kind == .remove ? .danger : .primary)).disabled(busy)
                            .phoneStop(press.kind.rawValue, ring)
                            .accessibilityIdentifier("runbook-\(press.kind.rawValue)-\(book.id)")
                    }
                }
            }
            PhoneProblemLine(problem: settings.problem)
        }
        .alert(asking?.ask.question ?? "", isPresented: Binding(get: { asking != nil }, set: { if !$0 { asking = nil } }),
               presenting: asking) { asked in
            Button(asked.ask.confirm, role: .destructive) { Task { await settings.pressAdded(book.id, asked.press) } }
            Button(asked.ask.keep, role: .cancel) {}
        }
    }

    private func pressAdded(_ press: PhoneRunbooksPage.Press) {
        guard !busy else { return }
        if let ask = press.ask {
            asking = Asked(press: press, ask: ask)
            return
        }
        Task { await settings.pressAdded(book.id, press) }
    }

    private func applyChange(_ apply: PhoneRunbooksPage.Apply) {
        guard !busy else { return }
        Task { await settings.applyRunbook(book.id, commit: apply.commit) }
    }

    private func set(_ on: Bool) {
        guard !busy, on != book.enabled else { return }
        Task { await settings.setRunbook(book.id, on: on) }
    }
}
