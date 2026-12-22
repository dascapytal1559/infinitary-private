import InfinitaryKit
import SwiftUI

/// The accepted phone Settings plan: the desktop's section names and order, each opening in this same card.
/// INF-330's approved plan, part phone-card (docs/ios.md, "Settings on Home"): Settings is one card on Home, above the
/// message box, so the box stays usable while Settings is read. Its place lives in `PhoneSettingsCardModel`.
/// INF-2820 piece 1: Your computer leads the list, the computer's own page with Leave and Forget (`PhoneComputerPage`);
/// Theme and approvals keep their existing owners.
/// INF-3563: Projects, Intelligence, Runbooks, Usage and Automation are the computer's own pages in the computer's
/// words (docs/ios.md, "Settings pages in the computer's words"); signing in stays on the computer. The fork's Features
/// lists what the computer's build adds (FORK.md), and its Programs what the person's computers run.
/// INF-14041, the captain's picks: a switch at the top shows one side at a time, First mate (the computer's rows) and
/// This phone or This iPad (this device's own), so each setting has one place and General and Devices are gone.
struct PhoneSettingsSheet: View {
    let session: ReadOnlySession
    /// Where the card shows and what it keeps while the app runs: every door asks it, such as a panel's
    /// `point.openSettings`, the gear and Command-Comma, and Command-I or the reach line for Your computer.
    let card: PhoneSettingsCardModel
    /// Whether Home shows this card. Beside the shown card it is its surface and title, and reads nothing.
    let shown: Bool
    let row: PhoneCardRow
    let model: PhoneModel
    /// What Your computer's choices do once Settings has left Home (`PhoneComputerPage`).
    let leave: (ReadOnlySession) -> Void
    let forget: (String) -> Void
    let add: (PhoneAddWay) -> Void
    /// The minus: the card leaves Home and keeps its place.
    @Environment(\.phoneCloseSettings) private var dismiss
    /// The workspace's panels, whose Knowledge browser the Knowledge page draws.
    @Environment(PhonePanelsModel.self) private var panels: PhonePanelsModel?
    @Environment(PhoneMessageContext.self) private var messageContext
    /// A text field of a page is being typed in, as `phoneSettingsField` reaches it from the card.
    @FocusedValue(\.phoneSettingsField) private var fieldFocused
    /// The card's surface as drawn, which the plain edges beside it take while it is the shown card.
    @State private var cardHeight: CGFloat = 0
    @Environment(PhoneSecrets.self) private var secrets: PhoneSecrets?
    @Environment(PhoneAppearance.self) private var appearance: PhoneAppearance?
    @Environment(PhoneGoogle.self) private var google: PhoneGoogle?
    @Environment(PhoneSettings.self) private var settings: PhoneSettings?
    @Environment(PhonePushes.self) private var pushes: PhonePushes?
    @FocusState private var themeFocused: Bool
    @FocusState private var followFocused: Bool
    /// Under System Light/Dark, the pick the arrow keys move: Dark (`true`) or Light, the top group, where nil starts, so
    /// the keys to reach a row below never depend on the device's mode.
    @State private var keyedPick: Bool?
    @FocusState private var languageFocused: Bool
    @FocusState private var swipeFocused: Bool
    @FocusState private var foldFocused: Bool
    @FocusState private var pencilFocused: Bool
    @FocusState private var groupingFocused: Bool
    /// Which About link the keyboard rings; none until Tab is pressed.
    @State private var aboutRing: String?
    @Environment(\.openURL) private var openURL
    /// The section shown, or nil for the list, kept on the card past its minus.
    private var section: Section? {
        get { card.section }
        nonmutating set { card.section = newValue }
    }
    /// The pages opened inside a section, outermost first: an automation, its review, a project, a program.
    private var path: [Detail] {
        get { card.path }
        nonmutating set { card.path = newValue }
    }
    private var lastSection: Section {
        get { card.lastSection }
        nonmutating set { card.lastSection = newValue }
    }
    /// The side the list shows; a page opened on the other side, from a panel or a key, shows its own side on Back.
    private var side: Side {
        get { card.side }
        nonmutating set { card.side = newValue }
    }
    @State private var browsing = false
    @Environment(\.layoutDirection) private var layoutDirection
    /// The page last read for, so a page reads at once as it opens and a burst of changes reads once.
    @State private var followed: Place?

    private typealias Side = PhoneSettingsCard.Side
    private typealias Section = PhoneSettingsCard.Section
    private typealias Detail = PhoneSettingsCard.Page

    private struct Place: Hashable {
        let section: Section?
        let detail: Detail?
    }

    /// What the open page reads again on: where it is, the computer coming into reach, and what the computer said changed.
    private struct Watch: Hashable {
        let place: Place
        let contact: String
        let settings: Int
        let work: Int
    }

    private var device: String { UIDevice.current.userInterfaceIdiom == .pad ? PhoneMessages.phoneSettingsThisIpad() : PhoneMessages.phoneSettingsThisPhone() }
    /// The same device inside a sentence: lowercasing the heading would read "this ipad".
    private var thisDevice: String { UIDevice.current.userInterfaceIdiom == .pad ? PhoneMessages.phoneSettingsThisIpadInline() : PhoneMessages.phoneSettingsThisPhoneInline() }
    /// The name this device offers with its approval key, the same one it joined with.
    private var label: String { UIDevice.current.userInterfaceIdiom == .pad ? "iPad" : "iPhone" }

    /// The version the person would read back to someone, as the app was built: the marketing version and its build.
    static var version: String { PhoneAppVersion.current ?? "0 (0)" }

    var body: some View {
        VStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 0) {
                head
                if shown {
                    ZStack { content }
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: shown ? .infinity : nil, alignment: .topLeading)
            // The Knowledge page runs to the card's foot, and the surface rounds only its own fill, so the page is cut here.
            .clipShape(RoundedRectangle(cornerRadius: PhoneTheme.cardRadius, style: .continuous))
            .phoneCardSurface()
            // A page's text field speaks for the card as a panel card's page does, so the message box steps aside.
            .focusedValue(\.phoneSettingsField, true)
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("phone-settings-card")
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { cardHeight = $0 }
            // The card takes the stage's room before the space under it, which only fills what the card leaves.
            .layoutPriority(1)
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .onChange(of: shown ? cardHeight : nil, initial: true) { _, height in if let height { row.height = height } }
        .onChange(of: shown, initial: true) { _, shown in card.inFront = shown }
        // Only the shown card speaks for a text box in it, as a panel's card does (`PhonePanelCardPane`).
        .onChange(of: shown && typing, initial: shown) { was, typing in
            if shown || was { messageContext.panelCardTyping = typing }
        }
        .onDisappear { if shown { messageContext.panelCardTyping = false; card.inFront = false; messageContext.onScreen.show(nil) } }
        .onChange(of: onScreen, initial: shown) { was, now in if was != nil || now != nil { messageContext.onScreen.show(now) } }
        .task(id: shown ? knowledgeShown : nil) { if shown { await readKnowledgeTitle() } }
        // INF-3454: Integrations shows once the computer answered its connections; one that cannot hides it.
        .task(id: shown ? session.contact : nil) { if shown { await google?.refresh() } }
        .task(id: shown ? watch : nil) { if shown { await follow() } }
        // A page the computer stopped answering leaves the list.
        .onChange(of: shown ? listed : nil) { _, listed in
            if let listed, let section, !listed.contains(section), !waiting(section) {
                path = []; settings?.closeRule(); settings?.closeProgram(); settings?.closeFeature(); self.section = nil
            }
        }
        .onChange(of: card.state.asks, initial: true) { _, _ in arrived() }
        .font(PhoneFont.body).foregroundStyle(PhoneTheme.text).tint(PhoneTheme.accent)
    }

    /// A text box in the card holds the keyboard: a field on one of its pages, or the Knowledge browser's own.
    private var typing: Bool {
        (messageContext.keyboardUp && fieldFocused == true) || (section == .knowledge && panels?.knowledgeHost?.typing == true)
    }

    /// What a message sent now says is on screen (docs/composer.md, "What is on screen"): the page, and the automation,
    /// project, program, rule, concept or finding open on it. This device's own sections and Settings' list say nothing.
    private var onScreen: PhoneOnScreen.Place? {
        guard shown, let section, let id = section.onScreenID else { return nil }
        return PhoneOnScreen.Place(section: id, page: section.title, item: openItem(section))
    }

    private func openItem(_ section: Section) -> PhoneOnScreen.Item? {
        switch section {
        case .automation:
            guard detail != nil, let rule = settings?.rule else { return nil }
            return .init(id: rule.id, title: rule.title)
        case .projects:
            guard case .project(let id) = detail, let project = settings?.projects?.projects.first(where: { $0.id == id }) else { return nil }
            return .init(id: id, title: project.name)
        case .programs:
            // A computer that could not be read opens as a program does, under an id the desktop names nothing by
            // (`COMPUTER_ID` in src/renderer/src/settings/phonePages.ts), so there the page goes alone.
            guard case .program = detail, let program = settings?.program, !program.id.hasPrefix("computer:") else { return nil }
            return .init(id: program.id, title: program.title)
        case .runbooks:
            guard case .runbook(let id) = detail, let book = settings?.runbooks?.book(id) else { return nil }
            return .init(id: book.id, title: book.name)
        case .features:
            // A computer that sends no feature ids names no feature, so there the page goes alone.
            guard case .feature = detail, let feature = settings?.feature, let item = feature.item else { return nil }
            return .init(id: item, title: feature.title)
        case .knowledge:
            guard let open = knowledgeShown else { return nil }
            return (open.tabWord ?? (card.knowledgeTitle?.open == open ? card.knowledgeTitle?.title : nil)).map { .init(id: open.item, title: $0) }
        case .computer, .intelligence, .usage, .integrations, .notifications, .appearance, .approvals, .about:
            return nil
        }
    }

    private var knowledgeShown: PhoneKnowledgeOpen? {
        section == .knowledge ? card.state.knowledgeShown(width: card.knowledgeWidth) : nil
    }

    /// Reads what the computer calls the rule, concept or finding open in Knowledge: the browser keeps its place by id
    /// alone. Until the answer the page goes without an item, so a message carries what its label says.
    private func readKnowledgeTitle() async {
        guard let open = knowledgeShown, let read = open.read,
              let answer = try? await session.panelAsk(read.channel, read.args) else { return }
        card.knowledgeTitle = (open, PhoneKnowledgeOpen.title(in: answer))
    }

    /// The card's title row, as a panel's card draws one: Back once a section is open, the page's name, and while it
    /// shows Maximize card on an iPad and the minus, which takes the card off Home with its place kept.
    private var head: some View {
        HStack(alignment: .center, spacing: PhoneTheme.space2) {
            if shown, section != nil {
                Button { back() } label: { backLook.frame(minHeight: 44).contentShape(Rectangle()) }
                    .buttonStyle(.plain)
                    .accessibilityLabel(backLabel)
                    .accessibilityIdentifier("phone-settings-back")
                    .background { backKeys }
            }
            Text(shown ? title : PhoneMessages.phoneCommonSettings())
                .font(.custom("SpaceGrotesk-Light", size: 17, relativeTo: .headline).weight(.medium))
                .lineLimit(2).accessibilityAddTraits(.isHeader).accessibilityIdentifier("phone-settings-title")
            Spacer(minLength: PhoneTheme.space2)
            if shown {
                if section == .programs, detail == nil, let settings, let page = settings.programs {
                    PhoneProgramsRefresh(words: page.refresh, settings: settings).buttonStyle(.plain)
                }
                PhoneCardSizeButton()
                Button { dismiss() } label: {
                    Label(PhoneCardWords.panelLeave, systemImage: "minus")
                        .labelStyle(.iconOnly).frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
                }
                .keyboardShortcut("m", modifiers: [.command, .shift])
                .accessibilityHint(PhoneCardWords.panelLeaveRest)
                .accessibilityIdentifier("close-phone-settings")
            }
        }
        .padding(.leading, shown && section != nil ? PhoneTheme.space2 : PhoneTheme.space4)
        .padding(.trailing, PhoneTheme.space2).padding(.top, PhoneTheme.space2)
    }

    @ViewBuilder private var content: some View {
        if let section {
            if section == .knowledge {
                if let knowledgePanels { PhoneKnowledgePage(card: card, panels: knowledgePanels, back: { back() }) }
            } else if section.live == nil {
                page { own(section) }
            } else if let settings {
                live(section, settings)
            }
        } else {
            // The list is longer than the card: the ring a key moves brings its row into view.
            ScrollViewReader { proxy in
                page { sections }
                    .onChange(of: lastSection) { _, section in
                        if browsing { withAnimation(.easeOut(duration: PhoneTheme.fadeSeconds)) { proxy.scrollTo(section) } }
                    }
            }
        }
    }

    /// The sections this phone draws itself.
    @ViewBuilder private func own(_ section: Section) -> some View {
        switch section {
        case .computer:
            PhoneComputerPage(session: session, model: model, leave: leave, forget: forget, add: add)
            // INF-14041: what this phone may do on the computer, then Infinitary on the computer and its update where it
            // answers them, then Tailscale in this app, which exists only to reach the computer. The sample has neither.
            VStack(alignment: .leading, spacing: PhoneTheme.space2) {
                Text(capability).font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary).accessibilityIdentifier("this-phone-capability")
                Text(PhoneMessages.phoneSettingsConversationStays(computer: session.mac.name)).font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary)
            }
            if session.homeUpdates { PhoneHomeUpdateControls(session: session, row: true) }
            if !session.isSample { PhoneTailscaleSection(tailscale: model.tailscale) }
        case .about:
            VStack(alignment: .leading, spacing: PhoneTheme.space2) {
                Text("Infinitary").font(PhoneFont.headline)
                Text(PhoneMessages.phoneSettingsVersion(version: Self.version)).font(PhoneFont.data).foregroundStyle(PhoneTheme.muted)
                    .accessibilityIdentifier("app-version")
                if let privacy = URL(string: PhoneContract.privacyPolicyPage),
                   let store = URL(string: PhoneContract.appStorePage) {
                    Link(PhoneMessages.phoneSettingsPrivacy(), destination: privacy)
                        .font(PhoneFont.callout).foregroundStyle(PhoneTheme.accent).frame(minHeight: 44)
                        .padding(.top, PhoneTheme.space3).accessibilityIdentifier("privacy-policy")
                        .pressedByKeys { openURL(privacy) }
                        .phoneStop("privacy-policy", PhoneStopRing(at: aboutRing), outset: 4)
                        .accessibilityAddTraits(aboutRing == "privacy-policy" ? .isSelected : [])
                    Link(PhoneMessages.phoneSettingsAppStore(), destination: store)
                        .font(PhoneFont.callout).foregroundStyle(PhoneTheme.accent).frame(minHeight: 44)
                        .accessibilityIdentifier("app-store")
                        .pressedByKeys { openURL(store) }
                        .phoneStop("app-store", PhoneStopRing(at: aboutRing), outset: 4)
                        .accessibilityAddTraits(aboutRing == "app-store" ? .isSelected : [])
                        // The two links are the page's only controls.
                        // SwiftUI focus set as the page appears inside Settings can fail to land, as it did on the
                        // sample's Your computer, and never takes Tab, so the scene's native keyboard owner walks them as
                        // a Settings page walks its stops: Return or Space with nothing ringed opens the privacy policy,
                        // Tab or the arrows ring a link and Return or Space opens the ringed one. Esc goes Back.
                        .background {
                            PhoneBrowsingKeys(active: true, returnOpens: true, keys: [.up, .down, .next, .open, .stop], yieldsToTextInput: true) { key in
                                let stops = ["privacy-policy", "app-store"]
                                let at = aboutRing.flatMap { stops.firstIndex(of: $0) }
                                switch key {
                                case .up: aboutRing = stops[max((at ?? 1) - 1, 0)]
                                case .down: aboutRing = stops[at.map { min($0 + 1, stops.count - 1) } ?? 0]
                                case .next: aboutRing = stops[at.map { ($0 + 1) % stops.count } ?? 0]
                                case .open: openURL(aboutRing == "app-store" ? store : privacy)
                                case .stop: back()
                                case .left, .right: break
                                }
                            }.frame(width: 0, height: 0).accessibilityHidden(true)
                        }
                }
            }
            .onDisappear { aboutRing = nil }
        case .appearance:
            if let appearance { theme(appearance) }
        case .integrations:
            // INF-3454's phone part: Google's row, under Integrations as on the computer.
            if let google { PhoneGoogleSection(session: session, google: google) }
        case .notifications:
            if let pushes { PhonePushSection(session: session, pushes: pushes) }
        case .approvals:
            if let secrets, secrets.standing != .unavailable { approvals(secrets) }
        case .knowledge, .projects, .intelligence, .runbooks, .usage, .automation, .programs, .features:
            EmptyView()
        }
    }

    /// The computer's own pages, each drawn from what its row rules answered.
    @ViewBuilder private func live(_ section: Section, _ settings: PhoneSettings) -> some View {
        switch section {
        case .intelligence:
            if let page = settings.intelligence { PhoneIntelligenceView(page: page, back: back) }
        case .usage:
            if let page = settings.usage { PhoneUsageView(page: page, settings: settings, back: back) }
        case .runbooks:
            if case .runbook(let id) = detail, let book = settings.runbooks?.book(id) {
                PhoneRunbookView(book: book, settings: settings, back: back)
            } else if let page = settings.runbooks {
                PhoneRunbooksView(page: page, settings: settings, open: { open(.runbook($0)) }, back: back)
            }
        case .features:
            if case .feature = detail, let feature = settings.feature {
                PhoneFeatureView(page: feature, back: back)
            } else if let page = settings.features {
                PhoneFeaturesView(page: page, settings: settings, open: { open(.feature($0)) }, back: back)
            }
        case .programs:
            ZStack {
                if case .program = detail, let program = settings.program {
                    PhoneProgramView(page: program, back: back)
                } else if let page = settings.programs {
                    PhoneProgramsView(page: page, settings: settings, open: { open(.program($0)) }, back: back)
                }
            }
            // One fresh reading as the section opens or its computer comes back, as the computer's own page asks: the
            // list and a program's page are the same visit.
            .task(id: session.contact == "in-reach") { await settings.askPrograms() }
        case .projects:
            if case .project(let id) = detail, let project = settings.projects?.projects.first(where: { $0.id == id }) {
                PhoneProjectView(project: project, settings: settings, back: back)
            } else if let page = settings.projects {
                PhoneProjectsView(page: page, open: { open(.project($0)) }, back: back)
            }
        case .automation:
            if case .review = detail, let rule = settings.rule, let review = rule.review {
                PhoneRuleReviewView(page: rule, review: review, settings: settings, back: back, turnedOn: {
                    path.removeAll { if case .review = $0 { true } else { false } }
                })
            } else if case .rule = detail, let rule = settings.rule {
                PhoneRuleView(page: rule, settings: settings, review: { open(.review(rule.id), over: true) }, back: back)
            } else if let page = settings.automation {
                PhoneAutomationView(page: page, settings: settings, open: { open(.rule($0)) }, back: back)
            }
        case .computer, .integrations, .notifications, .appearance, .approvals, .about, .knowledge:
            EmptyView()
        }
    }

    /// The page under the top bar: the deepest opened one the computer's answers still hold, so a rule deleted or a
    /// project removed on the computer falls back to its list.
    private var detail: Detail? {
        path.last { detail in
            switch detail {
            case .rule(let id): settings?.rule?.id == id
            case .review(let id): settings?.rule?.id == id && settings?.rule?.review != nil
            case .project(let id): settings?.projects?.projects.contains(where: { $0.id == id }) == true
            case .program(let id): settings?.program?.id == id
            case .runbook(let id): settings?.runbooks?.book(id) != nil
            case .feature(let id): settings?.feature?.id == id
            }
        }
    }

    /// Back as the card's title row draws it: the chevron and the name of where it goes.
    private var backLook: some View {
        HStack(spacing: PhoneTheme.space2) {
            PhoneSymbol.rowChevron.rotationEffect(.degrees(180))
            // The page's own title keeps the room: a long parent name, or a long word in another language, cuts off first.
            CappedWidth(most: 120) { Text(parent ?? PhoneMessages.shellTopBarBack()).lineLimit(1) }
        }
        .foregroundStyle(PhoneTheme.accent)
    }

    /// The title row names Settings or the section. A page under a section leads with its own name instead, where a
    /// long one wraps.
    private var title: String {
        guard let section else { return PhoneMessages.phoneCommonSettings() }
        return detail == nil ? section.title : ""
    }

    /// Where Back goes, as the title row names it: Settings or the section. From a page under a page it names
    /// nothing, and the row reads plain Back.
    private var parent: String? {
        guard let section else { return PhoneMessages.phoneCommonSettings() }
        guard let detail, let index = path.lastIndex(of: detail) else {
            return PhoneMessages.phoneCommonSettings()
        }
        return index == 0 ? section.title : nil
    }

    /// Back's spoken name: where it goes, or plain Back from a page under a page.
    private var backLabel: String {
        guard detail != nil else { return PhoneMessages.phoneSettingsBack() }
        return parent.map { PhoneMessages.phoneSettingsBackTo(place: $0) } ?? PhoneMessages.shellTopBarBack()
    }

    private func back() {
        settings?.problem = nil
        if let detail, let index = path.lastIndex(of: detail) {
            path.removeSubrange(index...)
        } else if !path.isEmpty {
            path = []
        } else {
            section = nil
        }
        if path.isEmpty { settings?.closeProgram(); settings?.closeFeature() }
        if !path.contains(where: { if case .project = $0 { false } else { true } }) { settings?.closeRule() }
    }

    /// Command-[ and Esc, unseen beside Back. A page that owns its keys (`PhoneBrowsingKeys`) hears Esc before this does.
    private var backKeys: some View {
        Group {
            Button(backLabel) { back(by: .command) }.keyboardShortcut("[", modifiers: .command)
            Button(PhoneMessages.shellTopBarBack()) { back(by: .escape) }.keyboardShortcut(.cancelAction)
        }
        .frame(width: 0, height: 0).hidden()
    }

    private enum BackKey { case command, escape }

    /// Goes back as the nearest Back does: a rule open over the Knowledge list has its own, inside its page. The page
    /// takes Esc as the computer's does, clearing Find before it is left (`PanelWebHost.onEscape`), and Esc in a text
    /// field anywhere else, such as the message box under the card, is that field's.
    private func back(by key: BackKey) {
        let page = section == .knowledge ? panels?.knowledgeHost : nil
        switch key {
        case .command:
            if let page, card.state.knowledgeOpen { page.pressEscape() } else { back() }
        case .escape:
            if let page, page.holdsKeys { page.pressEscape(); return }
            if phoneFocusTakesText() { return }
            if let page { page.pressEscape() } else { back() }
        }
    }

    private func open(_ detail: Detail, over: Bool = false) {
        settings?.problem = nil
        switch detail {
        case .rule(let id), .review(let id): if !over { settings?.openRule(id) }
        case .program(let id): settings?.openProgram(id)
        case .feature(let id): settings?.openFeature(id)
        case .project, .runbook: break
        }
        card.open(detail, over: over)
    }

    private var watch: Watch {
        Watch(place: Place(section: section, detail: path.last), contact: session.contact,
              settings: session.settingsRevision, work: section == .usage ? session.workRevision : 0)
    }

    /// Reads what the page under the top bar shows: at once as it opens, once after a burst of changes settles, and
    /// again as often as the computer's own page does. The list reads every page, for its one-line summaries.
    private func follow() async {
        guard let settings else { return }
        let place = watch.place
        if followed == place {
            try? await Task.sleep(for: .milliseconds(400))
            if Task.isCancelled { return }
        }
        followed = place
        guard let section else { await settings.refresh(); return }
        guard let live = section.live else { return }
        await settings.refresh(live)
        while let wait = section.readsEvery {
            try? await Task.sleep(for: wait)
            if Task.isCancelled { return }
            await settings.refresh(live)
        }
    }

    private var sections: some View {
        VStack(alignment: .leading, spacing: PhoneTheme.space4) {
            sideSwitch
            rows
        }
    }

    /// The switch at the top: First mate, the computer's settings, and This phone or This iPad. The captain named the
    /// computer's side First mate rather than the computer's own name.
    private var sideSwitch: some View {
        Picker(PhoneMessages.phoneSettingsSides(), selection: Binding(get: { side }, set: { show($0) })) {
            Text(PhoneMessages.phoneSettingsSideFirstMate()).tag(Side.computer)
            Text(device).tag(Side.phone)
        }
        .pickerStyle(.segmented).labelsHidden()
        .accessibilityIdentifier("phone-settings-sides")
    }

    /// INF-570's approved plan, the captain's bottom-gap: the registry pages sit in a box of their own under the rest,
    /// with no header, as the desktop's tab column keeps them after a gap. The arrows walk both boxes as one list.
    private var rows: some View {
        let listed = self.listed
        return VStack(spacing: PhoneTheme.space4) {
            PhoneList { ForEach(listed.filter { !$0.registry }, id: \.self) { row($0) } }
            if listed.contains(where: \.registry) {
                PhoneList { ForEach(listed.filter(\.registry), id: \.self) { row($0) } }
            }
        }
        // The list reuses the scene's native keyboard owner, which steps aside for the message box under the card.
        .background(PhoneBrowsingKeys(active: shown && section == nil, returnOpens: true, yieldsToTextInput: true) { key in
            browsing = true
            switch key {
            case .up: moveSection(by: -1)
            case .down, .next: moveSection(by: 1)
            case .open: open(lastSection)
            case .stop: dismiss()
            // The arrows move toward the side drawn there, so a right-to-left language's first side is on the right.
            case .left: show(layoutDirection == .rightToLeft ? .phone : .computer)
            case .right: show(layoutDirection == .rightToLeft ? .computer : .phone)
            }
        })
    }

    private func row(_ section: Section) -> some View {
        Button { open(section) } label: {
            if section == .computer {
                PhoneRow(symbol: .computer, title: session.mac.name, line: summary(section), chevron: true)
            } else {
                PhoneRow(title: section.title, line: summary(section), chevron: true,
                         mark: section == .programs || section == .knowledge || section == .features ? PhoneMessages.settingsForkBadge() : nil)
            }
        }
        .buttonStyle(PhoneRowStyle())
        .overlay {
            if browsing, section == lastSection {
                RoundedRectangle(cornerRadius: PhoneTheme.controlRadius)
                    .strokeBorder(PhoneTheme.accent, lineWidth: 1.5)
            }
        }
        .accessibilityIdentifier("phone-settings-\(section.id)").id(section)
    }

    /// Shows one side, with the keyboard's ring on its first row.
    private func show(_ side: Side) {
        guard side != self.side else { return }
        self.side = side
        if let first = listed.first { lastSection = first }
    }

    private var capability: String {
        session.contact == "in-reach" && session.access != "full"
            ? PhoneMessages.phoneSettingsCapabilityRead(update: PhoneUpdate.side(phone: PhoneContract.version, computer: session.homeVersion).words(computer: session.mac.name))
            : PhoneMessages.phoneSettingsCapabilityFull(computer: session.mac.name)
    }

    /// The shown side's sections, less those with nothing to show: Integrations waits for the computer's connections,
    /// and each of the computer's own pages for the computer's answer. Those five arrive together, once each has been
    /// asked for, so the list changes under a finger once and not five times. Notifications shows once the phone can
    /// ask for them, never on the sample, and Secrets approvals while the computer offers Secrets.
    private var listed: [Section] {
        Section.allCases.filter { section in
            guard section.side == side else { return false }
            return switch section {
            case .integrations: google?.read == true
            case .projects: settings?.read == true && settings?.projects != nil
            case .intelligence: settings?.read == true && settings?.intelligence != nil
            case .runbooks: settings?.read == true && settings?.runbooks != nil
            case .usage: settings?.read == true && settings?.usage != nil
            case .automation: settings?.read == true && settings?.automation != nil
            case .programs: settings?.read == true && settings?.programs != nil
            case .features: settings?.read == true && settings?.features != nil
            case .knowledge: knowledgePanels?.knowledge != nil
            case .notifications: !session.isSample && pushes != nil
            case .approvals: secrets.map { $0.standing != .unavailable } ?? false
            case .computer, .appearance, .about: true
            }
        }
    }

    private func summary(_ section: Section) -> String {
        switch section {
        case .computer:
            session.isSample || model.kept.others.isEmpty
                ? session.reachWords
                : PhoneMessages.phoneSettingsMoreComputers(count: model.kept.others.count, reach: session.reachWords)
        case .about: PhoneMessages.phoneSettingsVersion(version: Self.version)
        case .notifications:
            session.homeTakesPushes && pushes?.permission == .on ? PhoneMessages.phoneSettingsStateOn() : PhoneMessages.phoneSettingsStateOff()
        case .approvals:
            switch secrets?.standing ?? .unavailable {
            case .enrolled: PhoneMessages.phoneSettingsStateOn()
            case .offered: PhoneMessages.phoneSettingsStateConfirm(computer: session.mac.name)
            case .damaged: PhoneMessages.phoneSettingsSetUpAgain()
            case .none, .unavailable, .replaced: PhoneMessages.phoneSettingsStateOff()
            }
        case .appearance: PhoneMessages.phoneSettingsThemeSummary(theme: appearance?.look.words ?? PhoneLook.device.words)
        case .projects: settings?.projects?.summary ?? ""
        case .intelligence: settings?.intelligence?.summary ?? ""
        case .runbooks: settings?.runbooks?.summary ?? ""
        case .usage: settings?.usage?.summary ?? ""
        case .automation: settings?.automation?.summary ?? ""
        case .programs: settings?.programs?.summary ?? ""
        case .knowledge: PhoneMessages.phoneSettingsKnowledgeSummary()
        case .features: PhoneMessages.phoneSettingsFeaturesSummary()
        case .integrations: PhoneMessages.phoneSettingsGoogleSummary(account: google.flatMap { $0.rows.isEmpty ? nil : PhoneFormats.list($0.rows.map { $0.account ?? PhoneMessages.phoneSettingsGoogleSignedIn() }) } ?? PhoneMessages.phoneSettingsGoogleSignedOut())
        }
    }

    private func open(_ section: Section) {
        settings?.problem = nil
        card.open(section)
    }

    private var knowledgePanels: PhonePanelsModel? { panels.flatMap { $0.reads(session) ? $0 : nil } }

    /// A section opened at a panel's word before its answer came: the computer's pages wait for the list's first reading,
    /// Integrations for the computer's connections. It leaves only once the answer says it is not there.
    private func waiting(_ section: Section) -> Bool {
        section.live != nil ? settings?.read != true : section == .integrations && google?.read != true
    }

    /// A door moved the card (`PhoneSettingsCard.ask`), or the card came back to Home: the computer's rule page it shows
    /// reads, any other page lets the rule go, and an earlier page's problem line goes.
    private func arrived() {
        settings?.problem = nil
        switch path.first {
        case .rule(let id)?, .review(let id)?: if settings?.rule?.id != id { settings?.openRule(id) }
        case .program(let id)?: if settings?.program?.id != id { settings?.openProgram(id) }
        case .feature(let id)?: if settings?.feature?.id != id { settings?.openFeature(id) }
        case .project?, .runbook?, nil: settings?.closeRule(); settings?.closeProgram(); settings?.closeFeature()
        }
    }

    private func moveSection(by offset: Int) {
        let sections = listed
        let index = sections.firstIndex(of: lastSection) ?? 0
        if sections.indices.contains(index + offset) { lastSection = sections[index + offset] }
    }

    private func page<Content: View>(@ViewBuilder content: () -> Content) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: PhoneTheme.space5, content: content)
                .padding(PhoneTheme.space5).frame(maxWidth: .infinity, alignment: .leading)
        }
        .phoneSettingsKeptScroll()
    }

    /// The captain's Approve and build: this device's own Theme, as tiles like the computer's, offering Dark, Light and
    /// each built-in color theme (INF-6888's part 3), under the computer's System Light/Dark switch, which wears a light
    /// pick and a dark pick by the device's own mode (docs/themes.md, "Following the computer"). The computer's Theme is
    /// never read or changed.
    ///
    /// The tiles hold focus while Appearance is open. The up arrow reaches the switch, where Return or Space turns it and
    /// the down arrow goes back. Under the switch the left and right arrows move the Light theme pick or the Dark theme
    /// pick, whichever is ringed, and the up and down arrows move the ring between them.
    private func theme(_ appearance: PhoneAppearance) -> some View {
        let keyed = keyedPick ?? false
        return VStack(alignment: .leading, spacing: PhoneTheme.space2) {
            Text(PhoneMessages.phoneSettingsTheme()).font(PhoneFont.headline)
            Text(PhoneMessages.phoneSettingsThemeScope(computer: session.mac.name, device: label))
                .font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary).accessibilityIdentifier("phone-theme-scope")
            PhoneThemeFollow(appearance: appearance)
                .padding(.vertical, PhoneTheme.space2)
                .focusable().focused($followFocused)
                .onKeyPress(.return) { appearance.follow(!appearance.following); return .handled }
                .onKeyPress(.space) { appearance.follow(!appearance.following); return .handled }
                .onKeyPress(.downArrow) { keyedPick = false; themeFocused = true; return .handled }
                .overlay { if followFocused { RoundedRectangle(cornerRadius: PhoneTheme.controlRadius).strokeBorder(PhoneTheme.accent, lineWidth: 1.5).padding(-3) } }
            PhoneThemeTiles(appearance: appearance, keyed: themeFocused && appearance.following ? keyed : nil)
            // The tiles take no keys of their own, and an unseen shortcut under a sheet never hears an unmodified arrow.
            // So the group holds focus while Appearance is open and its arrows move the choice, with no command.
            .focusable().focused($themeFocused)
            .onKeyPress(.leftArrow) { appearance.step(by: -1, dark: keyed); return .handled }
            .onKeyPress(.rightArrow) { appearance.step(by: 1, dark: keyed); return .handled }
            .onKeyPress(.upArrow) {
                if appearance.following && keyed { keyedPick = false } else { followFocused = true }
                return .handled
            }
            .onKeyPress(.downArrow) {
                if appearance.following && !keyed { keyedPick = true } else { languageFocused = true }
                return .handled
            }
            .onAppear { if card.swipeKeyed { card.swipeKeyed = false; swipeFocused = true } else { themeFocused = true } }
            textSize
            language
            swipeToDecide(appearance)
            if appearance.foldSeen { foldSplit(appearance) }
            if appearance.pencilSeen { pencilTop(appearance) }
            if groupingShown { crewGrouping(appearance); projectLabels(appearance) }
        }
    }

    /// Group crew animation is this device's own choice (docs/ios.md, "Grouping the crew"), shown as the computer
    /// shows its own: once the computer answers its grouping and two projects of the person's own are on its board, or
    /// a second computer runs work, or the choice is other than By computer. Tab reaches it; the arrows move the choice.
    private var groupingShown: Bool {
        guard session.homeGroupsCrew, let appearance else { return false }
        let drawn = PhoneCrewGrouping.drawn(saved: appearance.crewGrouping, heard: session.crewGrouping, homeGroupsCrew: true)
        return drawn != "computer" || !session.computers.isEmpty
            || (session.board?.projects.filter { $0.archived != true && !PhoneCrewGroups.builtIn($0) }.count ?? 0) >= 2
    }

    private static var groupingChoices: [PhoneChoice] {
        [PhoneChoice(value: "computer", label: PhoneMessages.settingsAppearanceCrewGroupingComputer()),
         PhoneChoice(value: "project", label: PhoneMessages.settingsAppearanceCrewGroupingProject()),
         PhoneChoice(value: "none", label: PhoneMessages.settingsAppearanceCrewGroupingNone())]
    }

    private func crewGrouping(_ appearance: PhoneAppearance) -> some View {
        let value = PhoneCrewGrouping.drawn(saved: appearance.crewGrouping, heard: session.crewGrouping, homeGroupsCrew: true)
        return VStack(alignment: .leading, spacing: PhoneTheme.space2) {
            Text(PhoneMessages.phoneSettingsCrewGrouping()).font(PhoneFont.headline)
                .padding(.top, PhoneTheme.space3)
            PhonePills(name: PhoneMessages.phoneSettingsCrewGrouping(), choices: Self.groupingChoices, value: value) {
                appearance.crewGrouping = $0
            }
            .focusable().focused($groupingFocused)
            .onKeyPress(.leftArrow) { stepGrouping(appearance, from: value, by: -1); return .handled }
            .onKeyPress(.rightArrow) { stepGrouping(appearance, from: value, by: 1); return .handled }
            .overlay { if groupingFocused { RoundedRectangle(cornerRadius: 10).strokeBorder(PhoneTheme.accent, lineWidth: 1.5).padding(-3) } }
            .accessibilityIdentifier("phone-crew-grouping")
            Text(PhoneMessages.phoneSettingsCrewGroupingScope(device: label))
                .font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary).fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("phone-crew-grouping-scope")
        }
    }

    private func stepGrouping(_ appearance: PhoneAppearance, from value: String, by offset: Int) {
        if let next = PhonePills.step(Self.groupingChoices, from: value, by: offset) { appearance.crewGrouping = next }
    }

    /// Which mark a project's group wears on Home (`PhoneProjectLabels`), shown with the grouping switch and kept while
    /// grouping is off.
    private func projectLabels(_ appearance: PhoneAppearance) -> some View {
        @Bindable var appearance = appearance
        return VStack(alignment: .leading, spacing: PhoneTheme.space2) {
            Text(PhoneMessages.phoneSettingsProjectLabels()).font(PhoneFont.headline)
            Picker(PhoneMessages.phoneSettingsProjectLabels(), selection: $appearance.projectLabels) {
                Text(PhoneMessages.phoneSettingsProjectLabelsIcons()).tag(PhoneProjectLabels.icons)
                Text(PhoneMessages.phoneSettingsProjectLabelsNames()).tag(PhoneProjectLabels.names)
            }
            .pickerStyle(.segmented).labelsHidden()
            .accessibilityIdentifier("phone-project-labels")
            Text(PhoneMessages.phoneSettingsProjectLabelsDeviceScope(device: label))
                .font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary).fixedSize(horizontal: false, vertical: true)
        }
        .padding(.top, PhoneTheme.space3)
    }

    /// The captain's Approve and build (INF-4713): Infinitary, cards and panels included, follows the device's own Text
    /// Size, so Appearance names where it is set rather than offering a size of its own (docs/ios.md, "Text size").
    private var textSize: some View {
        VStack(alignment: .leading, spacing: PhoneTheme.space2) {
            Text(PhoneMessages.phoneSettingsTextSize()).font(PhoneFont.headline)
            Text(PhoneMessages.phoneSettingsTextSizeScope(device: label))
                .font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary).fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("phone-text-size")
        }
        .padding(.top, PhoneTheme.space3)
    }

    /// The captain, on an iPhone Duo open like a book: "is there a way for the user to not split the view, but instead
    /// see what an ipad would see?" Split at the fold is this device's own switch (`PhoneFoldSplit`), on by default and
    /// shown once the device has shown a fold. Tab, or the down arrow from Language, reaches it; Return or Space turns it,
    /// and the up arrow goes back to Language.
    private func foldSplit(_ appearance: PhoneAppearance) -> some View {
        @Bindable var appearance = appearance
        return VStack(alignment: .leading, spacing: PhoneTheme.space2) {
            HStack(spacing: PhoneTheme.space3) {
                Text(PhoneMessages.phoneSettingsFoldSplit()).font(PhoneFont.headline)
                Spacer(minLength: 0)
                Toggle(PhoneMessages.phoneSettingsFoldSplit(), isOn: $appearance.splitAtFold)
                    .labelsHidden().tint(PhoneTheme.accent)
                    .focusable().focused($foldFocused)
                    .onKeyPress(.return) { appearance.splitAtFold.toggle(); return .handled }
                    .onKeyPress(.space) { appearance.splitAtFold.toggle(); return .handled }
                    .onKeyPress(.upArrow) { swipeFocused = true; return .handled }
                    .onKeyPress(.downArrow) {
                        guard appearance.pencilSeen else { return .ignored }
                        pencilFocused = true; return .handled
                    }
                    .overlay { if foldFocused { Capsule().strokeBorder(PhoneTheme.accent, lineWidth: 1.5).padding(-3) } }
                    .accessibilityIdentifier("phone-fold-split")
            }
            .padding(.top, PhoneTheme.space3)
            Text(PhoneMessages.phoneSettingsFoldSplitScope())
                .font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary).fixedSize(horizontal: false, vertical: true)
        }
    }

    /// The captain's Approve and build on comfortable Apple Pencil input, with its off switch: Move the message box for
    /// Apple Pencil is this device's own switch (`PhonePencilTop`), on by default, shown once the device has seen a Pencil
    /// and never sent to the computer or another device. Tab, or the down arrow from the row above, reaches it; Return or
    /// Space turns it, and the up arrow goes back to the row above.
    private func pencilTop(_ appearance: PhoneAppearance) -> some View {
        @Bindable var appearance = appearance
        return VStack(alignment: .leading, spacing: PhoneTheme.space2) {
            HStack(spacing: PhoneTheme.space3) {
                Text(PhoneMessages.phoneSettingsPencilTop()).font(PhoneFont.headline)
                Spacer(minLength: 0)
                Toggle(PhoneMessages.phoneSettingsPencilTop(), isOn: $appearance.pencilTop)
                    .labelsHidden().tint(PhoneTheme.accent)
                    .focusable().focused($pencilFocused)
                    .onKeyPress(.return) { appearance.pencilTop.toggle(); return .handled }
                    .onKeyPress(.space) { appearance.pencilTop.toggle(); return .handled }
                    .onKeyPress(.upArrow) {
                        if appearance.foldSeen { foldFocused = true } else { swipeFocused = true }
                        return .handled
                    }
                    .overlay { if pencilFocused { Capsule().strokeBorder(PhoneTheme.accent, lineWidth: 1.5).padding(-3) } }
                    .accessibilityIdentifier("phone-pencil-top")
            }
            .padding(.top, PhoneTheme.space3)
            Text(PhoneMessages.phoneSettingsPencilTopScope())
                .font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary).fixedSize(horizontal: false, vertical: true)
        }
    }

    /// The captain's Approve and build (the phone's languages, piece 4): the phone speaks its own language, which iOS
    /// sets on Infinitary's page in its Settings, so the row names it and opens that page, as Theme is this device's own.
    /// Tab, or the down arrow from Theme, reaches it; Return or Space opens it, and the up arrow goes back to Theme.
    private var language: some View {
        VStack(alignment: .leading, spacing: PhoneTheme.space2) {
            Text(PhoneMessages.settingsLanguage()).font(PhoneFont.headline).padding(.top, PhoneTheme.space3)
            Text(PhoneMessages.phoneSettingsLanguageScope(computer: session.mac.name, device: label))
                .font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary).fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("phone-language-scope")
            PhoneList {
                Button(action: openLanguage) {
                    PhoneRow(title: PhoneFormats.languageName, line: PhoneMessages.phoneSettingsLanguageOpen(), chevron: true)
                }
                .buttonStyle(PhoneRowStyle())
                .focusable().focused($languageFocused)
                .onKeyPress(.return) { openLanguage(); return .handled }
                .onKeyPress(.space) { openLanguage(); return .handled }
                .onKeyPress(.upArrow) { keyedPick = true; themeFocused = true; return .handled }
                .onKeyPress(.downArrow) {
                    swipeFocused = true; return .handled
                }
                .accessibilityIdentifier("phone-language")
            }
            .overlay { if languageFocused { RoundedRectangle(cornerRadius: PhoneTheme.cardRadius, style: .continuous).strokeBorder(PhoneTheme.accent, lineWidth: 1.5) } }
        }
    }

    /// INF-9611: Swipe to decide is this device's own switch (`PhoneSwipeToDecide`), off by default, saved beside
    /// Theme and never sent to the computer. Tab or the down arrow from Language reaches it; Return or Space flips it.
    private func swipeToDecide(_ appearance: PhoneAppearance) -> some View {
        @Bindable var appearance = appearance
        return VStack(alignment: .leading, spacing: PhoneTheme.space2) {
            HStack(spacing: PhoneTheme.space3) {
                Text(PhoneMessages.phoneSettingsSwipeToDecide()).font(PhoneFont.headline)
                Spacer(minLength: 0)
                Toggle(PhoneMessages.phoneSettingsSwipeToDecide(), isOn: $appearance.swipeToDecide)
                    .labelsHidden().tint(PhoneTheme.accent)
                    .focusable().focused($swipeFocused)
                    .onKeyPress(.return) { card.swipeKeyed = true; appearance.swipeToDecide.toggle(); return .handled }
                    .onKeyPress(.space) { card.swipeKeyed = true; appearance.swipeToDecide.toggle(); return .handled }
                    .onKeyPress(.upArrow) { languageFocused = true; return .handled }
                    .onKeyPress(.downArrow) {
                        if appearance.foldSeen { foldFocused = true; return .handled }
                        guard appearance.pencilSeen else { return .ignored }
                        pencilFocused = true; return .handled
                    }
                    .overlay { if swipeFocused { Capsule().strokeBorder(PhoneTheme.accent, lineWidth: 1.5).padding(-3) } }
                    .accessibilityIdentifier("phone-swipe-to-decide")
            }
            .padding(.top, PhoneTheme.space3)
            Text(PhoneMessages.phoneSettingsSwipeToDecideScope(device: label))
                .font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary).fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("phone-swipe-to-decide-scope")
        }
    }

    private func openLanguage() {
        if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
    }

    /// INF-1109's phone approvals (docs/secrets.md, "Remote decisions"): only while the computer offers Secrets, on
    /// their own page under This phone, titled Secrets approvals.
    /// INF-1690 piece 4: one switch, Approves secret uses, the same one Settings → Devices shows beside this phone on
    /// the computer. Turning it on offers this phone's key, and the computer's code comparison stays the one
    /// confirmation. Turning it off is the computer's, which confirms that too, so here it says where.
    private func approvals(_ secrets: PhoneSecrets) -> some View {
        VStack(alignment: .leading, spacing: PhoneTheme.space2) {
            if secrets.standing == .damaged {
                // INF-1109: a record this phone reads but cannot decode. Only this choice replaces it, under a new
                // device name, so the computer confirms the new key like a first one and keeps any earlier one.
                // Short enough that the button stays in view on a short card, such as one above the keyboard.
                Text(PhoneMessages.phoneSettingsApprovalDamaged(computer: session.mac.name, device: device))
                    .font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary).accessibilityIdentifier("approval-damaged")
                setUp(secrets, PhoneMessages.phoneSettingsSetUpAgain(), again: true)
                Text(PhoneMessages.phoneSettingsApprovalEarlierListed(computer: session.mac.name, device: thisDevice))
                    .font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary)
            } else {
                approvalSwitch(secrets)
                switch secrets.standing {
                case .offered:
                    Text(PhoneMessages.phoneSettingsApprovalConfirmOn(computer: session.mac.name))
                        .font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary)
                    Text(secrets.key?.code ?? "").font(PhoneFont.title.monospacedDigit()).foregroundStyle(PhoneTheme.text)
                        .accessibilityLabel(PhoneMessages.phoneSettingsApprovalCode(code: secrets.key?.code ?? "")).accessibilityIdentifier("approval-code")
                    Text(PhoneMessages.phoneSettingsApprovalCodesDiffer()).font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary)
                case .enrolled:
                    Text(PhoneMessages.phoneSettingsApprovalEnrolled(confirmation: ApprovalKey.confirmation, device: device))
                        .font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary).accessibilityIdentifier("approval-enrolled")
                    Text(PhoneMessages.phoneSettingsApprovalCode(code: secrets.key?.code ?? "")).font(PhoneFont.data).foregroundStyle(PhoneTheme.muted)
                    Text(PhoneMessages.phoneSettingsApprovalTurnOff(computer: session.mac.name)).font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary)
                case .replaced:
                    Text(PhoneMessages.phoneSettingsApprovalReplaced(computer: session.mac.name, device: thisDevice))
                        .font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary)
                case .none, .unavailable, .damaged:
                    Text(PhoneMessages.phoneSettingsApprovalOffer(computer: session.mac.name, confirmation: ApprovalKey.confirmation, device: thisDevice))
                        .font(PhoneFont.callout).foregroundStyle(PhoneTheme.secondary)
                }
            }
            if let problem = secrets.problem {
                Text(problem).font(PhoneFont.callout).foregroundStyle(PhoneTheme.warning).accessibilityIdentifier("approval-problem")
            }
        }
    }

    /// On while this phone approves or waits for the computer's confirmation; only turning it on acts here.
    private func approvalSwitch(_ secrets: PhoneSecrets) -> some View {
        let on = secrets.standing == .enrolled || secrets.standing == .offered
        return HStack(spacing: PhoneTheme.space3) {
            Text(PhoneMessages.phoneSettingsApprovesSecretUses()).font(PhoneFont.body).foregroundStyle(PhoneTheme.text)
            Spacer(minLength: 0)
            Toggle(PhoneMessages.phoneSettingsApprovesSecretUses(), isOn: Binding(get: { on }, set: { turnedOn in
                if turnedOn, !on { Task { await secrets.setUp(label: label) } }
            }))
            .labelsHidden().tint(PhoneTheme.accent)
            .disabled(on || secrets.busy || !session.canChange)
            .accessibilityIdentifier("approval-switch")
        }
    }

    private func setUp(_ secrets: PhoneSecrets, _ words: String, again: Bool = false) -> some View {
        Button(words) { Task { if again { await secrets.setUpAgain(label: label) } else { await secrets.setUp(label: label) } } }
            .buttonStyle(PhoneChoiceStyle(.primary))
            .disabled(secrets.busy || !session.canChange)
            .accessibilityIdentifier("approval-set-up")
    }
}

extension FocusedValues {
    /// Set by the Settings card around its pages, so the card knows a field of its own holds the keyboard.
    @Entry var phoneSettingsField: Bool?
}

/// Settings' sections as the card's list and pages draw them.
private extension PhoneSettingsCard.Section {
    var id: String { rawValue }

    /// The section's name: the phone's own word for its own sections, and for each of the computer's pages the
    /// computer's own name for that Settings tab.
    var title: String {
        switch self {
        case .computer: PhoneMessages.phoneComputerTitle()
        case .projects: PhoneMessages.panelSettingsProjects()
        case .intelligence: PhoneMessages.panelSettingsIntelligence()
        case .runbooks: PhoneMessages.panelSettingsRunbooks()
        case .usage: PhoneMessages.panelSettingsUsage()
        case .automation: PhoneMessages.panelSettingsAutomation()
        case .programs: PhoneMessages.panelSettingsPrograms()
        case .knowledge: PhoneMessages.panelSettingsKnowledge()
        case .features: PhoneMessages.panelSettingsFork()
        case .integrations: PhoneMessages.phoneSettingsIntegrations()
        case .notifications: PhoneMessages.phoneSettingsNotifications()
        case .appearance: PhoneMessages.phoneSettingsAppearance()
        case .approvals: PhoneMessages.phoneSettingsSecretsApprovals()
        case .about: PhoneMessages.phoneSettingsAbout()
        }
    }

    /// The computer's page behind the section, where it has one.
    var live: PhoneSettings.Section? {
        switch self {
        case .projects: .projects
        case .intelligence: .intelligence
        case .runbooks: .runbooks
        case .usage: .usage
        case .automation: .automation
        case .programs: .programs
        case .features: .features
        case .computer, .integrations, .notifications, .appearance, .approvals, .about, .knowledge: nil
        }
    }

    /// How often the computer's own page reads again with nothing said: its accounts and its automations. Programs
    /// reads what the computer already holds, for the reading's age, and runs nothing there.
    var readsEvery: Duration? {
        switch self {
        case .intelligence: .seconds(10)
        case .automation: .seconds(30)
        case .programs: .seconds(60)
        default: nil
        }
    }
}

/// Offers its one view at most `most` points across, so a title row, which offers any width, still cuts a long word off.
private struct CappedWidth: Layout {
    let most: CGFloat

    private func offer(_ proposal: ProposedViewSize) -> ProposedViewSize {
        ProposedViewSize(width: min(proposal.width ?? most, most), height: proposal.height)
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache _: inout ()) -> CGSize {
        subviews.first?.sizeThatFits(offer(proposal)) ?? .zero
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache _: inout ()) {
        subviews.first?.place(at: bounds.origin, proposal: offer(proposal))
    }
}
