import InfinitaryKit
import SwiftUI

/// A Settings list page on the phone, as Programs, Runbooks, Automation and Features all read (INF-489's plan, Split):
/// Find with how many it looks through, then each group under its head and count, one 44 pt row per entry, each
/// opening the entry's own page. What a page keeps beside its list, such as Pause all and its notes, comes after.
struct PhoneListPage<Row: Decodable & Sendable & Equatable & Identifiable, Label: View, Foot: View>: View where Row.ID == String {
    /// The page's name in its parts' identifiers, such as `programs-find`.
    let name: String
    /// The name in each row's identifier, such as `program-<id>`.
    let entry: String
    /// The Find field's words; nil leaves the field off, as before a first reading.
    let find: String?
    let finding: Binding<String>
    /// A line kept under Find, such as how fresh Programs' reading is; nil leaves the line off.
    var status: String?
    /// What the computer could not read, said above the list.
    var warning: String?
    let groups: [PhoneListGroup<Row>]
    /// What stands in the list's place while it holds none.
    let empty: String?
    /// Whether the list waits on a press's answer and takes no presses until then.
    var held = false
    /// The page's own stops after the rows, such as Pause all.
    var after: [PhoneStop] = []
    let open: (String) -> Void
    let back: () -> Void
    @ViewBuilder let label: (Row) -> Label
    @ViewBuilder let foot: (PhoneStopRing) -> Foot
    @FocusState private var typing: Bool

    private var stops: [PhoneStop] {
        (find == nil ? [] : [PhoneStop(id: "find", press: { typing = true })])
            + groups.flatMap { group in group.rows.map { row in PhoneStop(id: "row-\(row.id)", press: { open(row.id) }) } }
            + after
    }

    var body: some View {
        // A held list takes no keys either; Esc then goes back through the title row's own.
        PhoneStopsPage(stops: stops, active: !typing && !held, inset: PhoneTheme.space4, spacing: PhoneTheme.space3,
                       back: back) { ring in
            if find != nil || status != nil || warning != nil {
                VStack(alignment: .leading, spacing: PhoneTheme.space2) {
                    if let find {
                        TextField(find, text: finding)
                            .textFieldStyle(.phone).focused($typing)
                            .autocorrectionDisabled().textInputAutocapitalization(.never).submitLabel(.search)
                            .onKeyPress(.escape) { typing = false; return .handled }
                            .onKeyPress(.downArrow) { typing = false; return .handled }
                            .phoneStop("find", ring)
                            .accessibilityLabel(find).accessibilityIdentifier("\(name)-find")
                    }
                    if let status {
                        // Its line is kept while it is empty, so the list under it never moves up and down.
                        Text(status.isEmpty ? " " : status).font(PhoneFont.caption).foregroundStyle(PhoneTheme.secondary)
                            .fixedSize(horizontal: false, vertical: true)
                            .accessibilityHidden(status.isEmpty).accessibilityIdentifier("\(name)-status")
                    }
                    if let warning {
                        PhoneNoteLine(warning, color: PhoneTheme.warningWords).accessibilityIdentifier("\(name)-unreadable")
                    }
                }
            }
            VStack(alignment: .leading, spacing: PhoneTheme.space3) {
                ForEach(groups) { group in self.group(group, ring) }
                if let empty { PhoneNoteLine(empty).accessibilityIdentifier("\(name)-empty") }
            }
            .modifier(PhoneHeldView(held: held))
            foot(ring)
        }
    }

    private func group(_ group: PhoneListGroup<Row>, _ ring: PhoneStopRing) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .firstTextBaseline, spacing: PhoneTheme.space2) {
                Text(group.label).font(PhoneFont.caption.weight(.medium))
                Text(group.count).font(PhoneFont.micro)
            }
            .foregroundStyle(PhoneTheme.secondary)
            .accessibilityElement(children: .combine).accessibilityAddTraits(.isHeader)
            .accessibilityIdentifier("\(name)-\(group.id)")
            if let empty = group.empty {
                Text(empty).font(PhoneFont.caption).foregroundStyle(PhoneTheme.muted)
                    .fixedSize(horizontal: false, vertical: true).padding(.top, PhoneTheme.space2)
                    .accessibilityIdentifier("\(name)-empty-\(group.id)")
            }
            ForEach(group.rows) { row in
                // VoiceOver presses a button through a view that takes no touches, so a held list turns the press away here.
                Button { if !held { open(row.id) } } label: {
                    label(row).padding(.vertical, 6)
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).contentShape(Rectangle())
                }
                .buttonStyle(PhoneRowStyle()).phoneStop("row-\(row.id)", ring)
                .accessibilityIdentifier("\(entry)-\(row.id)")
            }
            if let note = group.note {
                Text(note).font(PhoneFont.caption).foregroundStyle(PhoneTheme.secondary)
                    .fixedSize(horizontal: false, vertical: true).padding(.top, PhoneTheme.space2)
            }
        }
    }
}

extension PhoneListPage where Foot == EmptyView {
    init(name: String, entry: String, find: String?, finding: Binding<String>, status: String? = nil, warning: String? = nil,
         groups: [PhoneListGroup<Row>], empty: String?, held: Bool = false, open: @escaping (String) -> Void,
         back: @escaping () -> Void, @ViewBuilder label: @escaping (Row) -> Label) {
        self.init(name: name, entry: entry, find: find, finding: finding, status: status, warning: warning, groups: groups,
                  empty: empty, held: held, open: open, back: back, label: label, foot: { _ in EmptyView() })
    }
}

/// A two-line row: its mark and name, then its second line in the longest of its wordings that fits the width.
struct PhoneListLines: View {
    let row: PhoneListRow
    /// Drawn faint, as an automation that is paused.
    var quiet = false

    var body: some View {
        HStack(alignment: .center, spacing: PhoneTheme.space2) {
            PhoneEntryMark(mark: row.mark)
            VStack(alignment: .leading, spacing: 2) {
                Text(row.name).font(PhoneFont.body).foregroundStyle(quiet ? PhoneTheme.muted : PhoneTheme.text).lineLimit(1)
                ViewThatFits(in: .horizontal) {
                    ForEach(row.lines, id: \.self) { Text($0).lineLimit(1) }
                }
                .font(PhoneFont.caption).foregroundStyle(row.mark == .warn ? PhoneTheme.warningWords : PhoneTheme.secondary)
                // A listener hears the whole line, whatever the width left of it.
                .accessibilityElement(children: .ignore).accessibilityLabel(row.lines.first ?? "")
            }
            Spacer(minLength: 0)
        }
    }
}

/// An entry's state line on its own page: its mark, then its state in the computer's words.
struct PhoneEntryState<Trailing: View>: View {
    let mark: PhoneDotTone
    let state: String
    let id: String
    @ViewBuilder var trailing: () -> Trailing

    var body: some View {
        HStack(alignment: .center, spacing: PhoneTheme.space2) {
            PhoneEntryMark(mark: mark)
            Text(state).font(PhoneFont.callout).foregroundStyle(PhoneTheme.text)
                .fixedSize(horizontal: false, vertical: true).accessibilityIdentifier(id)
            Spacer(minLength: 0)
            trailing()
        }
    }
}

extension PhoneEntryState where Trailing == EmptyView {
    init(mark: PhoneDotTone, state: String, id: String) {
        self.init(mark: mark, state: state, id: id, trailing: { EmptyView() })
    }
}

extension PhoneTheme {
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

/// An entry's mark: a diamond for one to look at, so it is told by its shape as well as its color, and otherwise its
/// status dot.
struct PhoneEntryMark: View {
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

/// What a press holds until its answer: nothing on it can be pressed at once, and it goes faint only when the answer
/// takes longer than an instant.
struct PhoneHeldView: ViewModifier {
    let held: Bool
    @State private var slow = false

    func body(content: Content) -> some View {
        content.allowsHitTesting(!held).opacity(slow ? 0.45 : 1)
            .modifier(PhoneSlowly(waiting: held, slow: $slow))
    }
}

/// Turns `slow` on once a wait has lasted 100 ms, so a quick answer never flashes.
struct PhoneSlowly: ViewModifier {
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
