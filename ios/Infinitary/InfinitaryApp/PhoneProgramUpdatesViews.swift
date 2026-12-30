import InfinitaryKit
import SwiftUI

/// The top bar's gear, which opens Settings. INF-1516, the captain's pick: while a program the crew runs has an update
/// offered or running, a dot stands at its upper right edge and nothing stands under the message box. It is a view of its
/// own so the reading that repeats every second while an update runs redraws the gear alone, not the whole app.
struct PhoneSettingsButton: View {
    let session: ReadOnlySession
    let open: () -> Void

    var body: some View {
        let notice = session.programUpdates?.notice
        Button(action: open) {
            PhoneSymbol.settings.image
                .overlay(alignment: .topTrailing) { if notice != nil { PhoneNoticeDot().offset(x: 5, y: -4) } }
        }
        .accessibilityLabel(PhoneMessages.phoneCommonSettings())
        // INF-2820 piece 2: with the computer button gone, Settings' value gives the computer shown and the reach line's
        // words, which keep the time it went out of reach that the button gave VoiceOver.
        .accessibilityValue([PhoneMessages.phoneSettingsComputerSummary(computer: session.mac.name, reach: session.reachLine), notice]
            .compactMap(\.self).joined(separator: ", "))
        .accessibilityIdentifier("phone-settings")
        .keyboardShortcut(",", modifiers: .command)
    }
}

/// INF-623: the programs the crew runs, updated from the phone as from the desktop's notice (docs/ios.md, "Updating the
/// programs the crew runs"). The computer's page in Settings always shows this row; Update opens "Update N computers?"
/// with the computers and their programs, whose own Update runs each program's updater on its computer and shows each
/// step as it moves.
struct PhoneProgramUpdatesControls: View {
    let session: ReadOnlySession
    @State private var open = false

    private var updates: PhoneProgramUpdates? { session.programUpdates }

    var body: some View {
        rowView.readingProgramUpdates(session)
            .sheet(isPresented: $open) {
                PhoneProgramUpdatesSheet(session: session) { open = false }
            }
    }

    private var rowView: some View {
        VStack(alignment: .leading, spacing: PhoneTheme.space2) {
            Text(PhoneMessages.updateProgramsRowTitle()).font(PhoneFont.headline)
            Text(rowStatus).font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary)
                .accessibilityIdentifier("program-updates-status")
            if updates?.shown == true {
                PhoneChoiceRow {
                    Button(PhoneMessages.updateProgramsUpdate()) { open = true }
                        .buttonStyle(PhoneChoiceStyle(.primary)).accessibilityIdentifier("program-updates-open")
                }
            }
        }
    }

    private var rowStatus: String {
        guard let updates else { return "" }
        if updates.shown { return updates.subline }
        let installed = updates.computers.contains { !$0.programs.isEmpty }
        return installed ? PhoneMessages.updateProgramsRowCurrent() : PhoneMessages.updateProgramsRowNone()
    }
}

extension View {
    /// INF-623: reads the programs the crew runs on reaching the computer, then every second while an update runs and
    /// every minute otherwise. The message box carries it, so the gear's dot shows with no visit to Settings.
    func readingProgramUpdates(_ session: ReadOnlySession) -> some View {
        modifier(PhoneProgramUpdatesReading(session: session))
    }
}

private struct PhoneProgramUpdatesReading: ViewModifier {
    let session: ReadOnlySession
    private var reads: Bool { session.homeProgramUpdates && session.contact == "in-reach" }

    func body(content: Content) -> some View {
        // Keyed on running too, as the desktop's reading is, so Update's answer that starts the updates restarts the loop
        // at once instead of waiting out the minute's sleep before the steps move.
        content.task(id: [reads, session.programUpdates?.running == true]) {
            while reads, !Task.isCancelled {
                try? await session.readProgramUpdates()
                try? await Task.sleep(for: .seconds(session.programUpdates?.running == true ? 1 : 60))
            }
        }
    }
}

/// "Update N computers?": the count, a row per computer with its programs' versions and steps, a computer too old to
/// say which it runs asking for Infinitary there first, then Not now and Update. It stays open while the updates run.
/// Return is Update and Escape is Not now.
private struct PhoneProgramUpdatesSheet: View {
    let session: ReadOnlySession
    let close: () -> Void
    @State private var busy = false
    @State private var problem: String?
    /// The sheet takes its content's height, so the buttons sit right under the table at every count.
    @State private var height: CGFloat = 360

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: PhoneTheme.space3) {
                if let updates = session.programUpdates {
                    VStack(alignment: .leading, spacing: PhoneTheme.space2 / 2) {
                        Text(updates.title).font(PhoneFont.headline).foregroundStyle(PhoneTheme.text)
                            .accessibilityAddTraits(.isHeader).accessibilityIdentifier("program-updates-title")
                        Text(updates.subline).font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary)
                    }
                    VStack(alignment: .leading, spacing: 0) {
                        ForEach(Array(updates.listed.enumerated()), id: \.offset) { _, computer in
                            computerRow(computer)
                            Divider().overlay(PhoneTheme.line)
                        }
                    }
                    if let problem {
                        Text(problem).font(PhoneFont.caption).foregroundStyle(PhoneTheme.warning)
                            .accessibilityIdentifier("program-updates-problem")
                    }
                    PhoneChoiceRow {
                        Button(PhoneMessages.updateProgramsNotNow(), action: close)
                            .buttonStyle(PhoneChoiceStyle(.secondary)).keyboardShortcut(.cancelAction)
                            .accessibilityIdentifier("program-updates-not-now")
                        Button(updates.running && !updates.canUpdate ? PhoneMessages.updateProgramsUpdating()
                               : PhoneMessages.updateProgramsUpdate()) { update() }
                            .buttonStyle(PhoneChoiceStyle(.primary)).keyboardShortcut(.defaultAction)
                            .disabled(busy || !updates.canUpdate)
                            .accessibilityIdentifier("program-updates-update")
                    }
                }
            }
            .padding(PhoneTheme.space4).frame(maxWidth: .infinity, alignment: .leading)
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { height = $0 }
        }
        .presentationDetents([.height(height), .large]).presentationDragIndicator(.visible).phoneSheetSurface()
    }

    private func computerRow(_ computer: PhoneProgramUpdates.Computer) -> some View {
        VStack(alignment: .leading, spacing: PhoneTheme.space2) {
            Text(computer.name).font(PhoneFont.callout.weight(.medium)).foregroundStyle(PhoneTheme.text)
            if computer.needsInfinitary == true {
                Text(PhoneMessages.updateProgramsNeedsInfinitary()).font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary)
            }
            ForEach(computer.programs, id: \.program) { program in
                VStack(alignment: .leading, spacing: PhoneTheme.space2 / 2) {
                    Text(PhoneProgramUpdates.line(program)).font(PhoneFont.data).foregroundStyle(PhoneTheme.text)
                    if let step = PhoneProgramUpdates.step(program) {
                        Text(step).font(PhoneFont.caption)
                            .foregroundStyle(program.step == "failed" ? PhoneTheme.warning : PhoneTheme.secondary)
                    }
                    if program.step == "failed", let output = program.output, !output.isEmpty {
                        Text(output).font(PhoneFont.micro).foregroundStyle(PhoneTheme.muted).lineLimit(6)
                    }
                }
                .accessibilityElement(children: .combine).accessibilityIdentifier("program-update-\(program.program)")
            }
        }
        .padding(.vertical, PhoneTheme.space2).frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityIdentifier("program-computer-\(computer.deviceId ?? "home")")
    }

    private func update() {
        busy = true
        problem = nil
        Task {
            do { try await session.updatePrograms() } catch { problem = error.localizedDescription }
            busy = false
        }
    }
}
