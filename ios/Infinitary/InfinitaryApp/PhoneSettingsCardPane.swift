import InfinitaryKit
import Observation
import SwiftUI

extension EnvironmentValues {
    /// Draws the Settings card's pane on Home, shown or beside the shown card, which the window that holds Settings'
    /// computers and choices supplies; with none, the card draws its surface alone.
    @Entry var phoneSettingsPane: (@MainActor (_ shown: Bool, _ row: PhoneCardRow) -> AnyView)? = nil
    /// Takes the Settings card off Home, as its minus does: Your computer's choices that leave this computer's Home call it.
    @Entry var phoneCloseSettings: @MainActor () -> Void = {}
}

/// INF-330's approved plan, part phone-card (docs/ios.md, "Settings on Home"): the one Settings card, held on this device
/// for as long as the app runs. Every door asks it (`PhoneSettingsCard.ask`), and Home brings it to the front at each ask.
@MainActor @Observable final class PhoneSettingsCardModel {
    private(set) var state = PhoneSettingsCard()
    /// Whether Home shows the card at the front, where the gear goes to its list.
    var inFront = false
    /// Swipe to decide changes how Home draws its cards, so a flip draws this card anew and SwiftUI focus leaves the
    /// switch; a key that flipped it sets this, and the Appearance page drawn anew puts focus back on the switch.
    var swipeKeyed = false
    /// The Knowledge page's width in points, which decides whether its list and its inspector show side by side.
    var knowledgeWidth: Double = 0
    /// What the computer calls the rule, concept or finding the Knowledge page last had open.
    private(set) var knowledgeTitle: (open: PhoneKnowledgeOpen, title: String?)?
    @ObservationIgnored private var titleRead: Task<Void, Never>?

    func ask(_ ask: PhoneSettingsCard.Ask) { state.ask(ask, inFront: inFront) }
    func hide() { state.hide() }
    func open(_ section: PhoneSettingsCard.Section) { state.open(section) }
    func open(_ page: PhoneSettingsCard.Page, over: Bool = false) { state.open(page, over: over) }
    func keepKnowledge(_ kept: PhoneJSON) { state.keepKnowledge(kept) }
    func keepScroll(_ offset: Double, at key: String) { state.scrolls[key] = offset }

    /// Reads what the computer calls the rule, concept or finding open in Knowledge: the browser keeps its place by id
    /// alone. Until the answer the page goes without an item, so a message carries what its label says. The read is held
    /// here and not by the page's view, whose `task` ends for good when SwiftUI says the page disappeared as it comes to
    /// the front (`PhoneKnowledgePage`).
    func readTitle(of open: PhoneKnowledgeOpen, from session: ReadOnlySession) {
        titleRead?.cancel()
        guard let read = open.read else { return }
        titleRead = Task {
            guard let answer = try? await session.panelAsk(read.channel, read.args), !Task.isCancelled else { return }
            knowledgeTitle = (open, PhoneKnowledgeOpen.title(in: answer))
        }
    }

    var section: PhoneSettingsCard.Section? {
        get { state.section }
        set { state.section = newValue }
    }
    var path: [PhoneSettingsCard.Page] {
        get { state.path }
        set { state.path = newValue }
    }
    var side: PhoneSettingsCard.Side {
        get { state.side }
        set { state.side = newValue }
    }
    var lastSection: PhoneSettingsCard.Section {
        get { state.lastSection }
        set { state.lastSection = newValue }
    }
}

/// The Settings card in Home's row, as a panel's card is drawn there (`PhonePanelCardPane`): the card's surface at the
/// stage's whole height, Settings' own views inside. Only the shown card draws its pages; beside it, its surface and title.
struct PhoneSettingsCardPane: View {
    let shown: Bool
    let row: PhoneCardRow
    @Environment(\.phoneSettingsPane) private var pane

    var body: some View {
        if let pane { pane(shown, row) } else { Color.clear }
    }
}

extension View {
    /// A Settings page's scroll view keeps its place on the card past the minus (`PhoneSettingsCard.scrolls`): it
    /// keeps its offset at rest once the person scrolled it, and starts there when the page is drawn again.
    func phoneSettingsKeptScroll() -> some View { modifier(PhoneSettingsKeptScroll()) }
}

private struct PhoneSettingsKeptScroll: ViewModifier {
    @Environment(PhoneSettingsCardModel.self) private var card: PhoneSettingsCardModel?

    func body(content: Content) -> some View {
        let key = card?.state.scrollKey
        // Each page is its own scroll view, born at its kept place: a place set after the first layout of a page drawn
        // again was lost, and one set before it was ignored.
        content
            .modifier(PhoneSettingsKeptPlace(card: card, key: key, kept: key.flatMap { card?.state.scrolls[$0] }))
            .id(key)
    }
}

private struct PhoneSettingsKeptPlace: ViewModifier {
    let card: PhoneSettingsCardModel?
    let key: String?
    @State private var position: ScrollPosition
    @State private var scrolled = false
    @State private var moving = false

    init(card: PhoneSettingsCardModel?, key: String?, kept: Double?) {
        self.card = card
        self.key = key
        _position = State(initialValue: kept.map { ScrollPosition(y: $0) } ?? ScrollPosition(edge: .top))
    }

    func body(content: Content) -> some View {
        content
            .scrollPosition($position)
            // Nothing is kept until the person scrolls this page, so the top a page starts at never replaces its place.
            // From then on the offset is kept where each scroll comes to rest and whenever it moves at rest: a row that
            // shrinks near the bottom moves it with no scroll at all. Offsets mid-scroll are not kept, since each keep
            // redraws the card.
            .onScrollPhaseChange { _, phase, context in
                moving = phase != .idle
                if moving { scrolled = true } else { keep(context.geometry.contentOffset.y) }
            }
            .onScrollGeometryChange(for: Double.self, of: { $0.contentOffset.y }) { _, offset in
                if !moving { keep(offset) }
            }
    }

    private func keep(_ offset: Double) {
        if scrolled, let card, let key { card.keepScroll(offset, at: key) }
    }
}

/// The Knowledge page inside the Settings card (docs/ios.md, "Knowledge in Settings"): the computer's own knowledge
/// browser, the Knowledge panel's card view, filling the card. It reads only; rules are changed by asking the first mate.
struct PhoneKnowledgePage: View {
    let card: PhoneSettingsCardModel
    let panels: PhonePanelsModel
    /// Leaves the page, as the title row's Back does, at an Escape the browser did not use.
    let back: @MainActor () -> Void
    @Environment(\.colorScheme) private var scheme
    @State private var holder = UUID()

    private var entry: PhonePanelCardEntry? {
        panels.knowledge.flatMap { card.state.knowledgePage($0, title: PhoneMessages.panelSettingsKnowledge()) }
    }

    var body: some View {
        VStack(spacing: 0) {
            if entry != nil, let host = panels.knowledgeHost {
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
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("phone-knowledge")
        .onGeometryChange(for: Double.self) { $0.size.width } action: { card.knowledgeWidth = $0 }
        // Only the shown page runs: one paged away from, or behind the minus, is born again from its kept place. Its place
        // on the screen comes from UIKit, since SwiftUI can say the page disappeared just after it appeared as the card
        // comes to the front, with the page still on the screen and no second appear.
        .background(PhoneKnowledgePresence(shown: { open(entry) }, left: { panels.closeKnowledge(holder: holder) }))
        .onChange(of: entry) { _, entry in open(entry) }
    }

    private func open(_ entry: PhonePanelCardEntry?) {
        if let entry { _ = panels.knowledgePage(entry, holder: holder, keep: { [card] in card.keepKnowledge($0) }, escaped: back) }
    }

    private func line(_ words: String) -> some View {
        Text(words).font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary)
            .fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity, alignment: .leading)
            .padding(PhoneTheme.space3)
    }
}

/// Whether the Knowledge page is in a window: `shown` once it is, `left` once it is not or is gone. Each runs on the next
/// turn of the main queue and only if the page is still where it said, so a page put back at once keeps its browser.
private struct PhoneKnowledgePresence: UIViewRepresentable {
    let shown: () -> Void
    let left: () -> Void

    func makeUIView(context: Context) -> Probe { Probe() }
    func updateUIView(_ probe: Probe, context: Context) { probe.shown = shown; probe.left = left }
    static func dismantleUIView(_ probe: Probe, coordinator: ()) {
        let left = probe.left
        DispatchQueue.main.async { left() }
    }

    final class Probe: UIView {
        var shown: () -> Void = {}
        var left: () -> Void = {}
        override func didMoveToWindow() {
            super.didMoveToWindow()
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                if window != nil { shown() } else { left() }
            }
        }
    }
}
