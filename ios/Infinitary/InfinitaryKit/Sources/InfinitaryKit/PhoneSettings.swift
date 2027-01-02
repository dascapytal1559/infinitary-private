import Foundation
import Observation

/// The phone's Settings pages over the computer's own Settings (docs/ios.md, "Settings pages in the computer's
/// words"): Intelligence, Automation, Usage, Projects, Runbooks and Programs. Each page reads what the computer's page reads,
/// hands it to the computer's own row rules (`PhoneSettingsWords`) and keeps the rows they answer, the fork's
/// Features among them. A page the computer does not answer stays nil and its row stays off Settings; out of reach, the last reading stays. What a
/// page changes goes through the computer's existing actions, and signing in stays on the computer.
@MainActor @Observable public final class PhoneSettings {
    public enum Section: String, CaseIterable, Sendable { case intelligence, automation, usage, projects, runbooks, programs, features }

    public private(set) var intelligence: PhoneIntelligencePage?
    public private(set) var automation: PhoneAutomationPage?
    public private(set) var usage: PhoneUsagePage?
    public private(set) var projects: PhoneProjectsPage?
    public private(set) var runbooks: PhoneRunbooksPage?
    public private(set) var programs: PhoneProgramsPage?
    /// The program whose page is open.
    public private(set) var program: PhoneProgramPage?
    /// A newer reading of the programs is on its way, and whether the person's Refresh asked for it, which holds the
    /// list as it was until the answer.
    public private(set) var readingPrograms = false
    public private(set) var refreshingPrograms = false
    /// The words in Programs' Find field, which stay while a program's page is open.
    public private(set) var programsFind = ""
    /// The words in Runbooks', Automation's and Features' Find fields, which stay while an entry's page is open.
    public private(set) var runbooksFind = ""
    public private(set) var automationFind = ""
    public private(set) var featuresFind = ""
    public private(set) var features: PhoneFeaturesPage?
    /// The feature whose page is open.
    public private(set) var feature: PhoneFeaturePage?
    /// Community, which reads and builds on its own: `refresh()` never asks for it.
    public let community: PhoneCommunity
    /// The automation whose page is open.
    public private(set) var rule: PhoneRulePage?
    /// Whether every page has been asked for once, so Settings can show its rows together.
    public private(set) var read = false
    /// What is changing now, by its row's id: that row's control waits for the computer's answer.
    public private(set) var changing: Set<String> = []
    /// Why the last change did not go through, in the computer's words.
    public var problem: String?

    @ObservationIgnored private let session: ReadOnlySession
    @ObservationIgnored private let words: PhoneSettingsWords?
    /// The computer's answers as they came, by what was asked: the script reads them, never this phone.
    @ObservationIgnored private var answers: [Reading: PhoneJSON] = [:]
    @ObservationIgnored private var usagePeriod: String
    @ObservationIgnored private var usageUnit: String
    @ObservationIgnored private var ruleID: String?
    @ObservationIgnored private var programID: String?
    @ObservationIgnored private var featureID: String?
    @ObservationIgnored private var programsFailedAt: Date?
    @ObservationIgnored private var ruleAnswers: (id: String, dates: PhoneJSON, runs: PhoneJSON)?
    /// Whether the last `keep` stopped because the computer was out of reach, which keeps the page as last read.
    @ObservationIgnored private var away = false

    private enum Reading: Hashable {
        case accounts, quota, providers, flagship, devices, automations, names, summary, repos, folder, books, integrations, features, programs
        /// This computer's accounts as Projects reads them, apart from Intelligence's, which a refusal here must not empty.
        case projectAccounts
    }
    private enum Answer { case value(PhoneJSON), away, refused }

    /// The period and unit Usage opens on are the computer's own defaults, which the script names on its first page.
    public init(session: ReadOnlySession, script: String?, period: String = "30d", unit: String = "tokens") {
        self.session = session
        words = script.flatMap { PhoneSettingsWords(script: $0) }
        community = PhoneCommunity(session: session, script: words)
        usagePeriod = period
        usageUnit = unit
    }

    public var canChange: Bool { session.canChange }

    /// Every page again, for the Settings list's one-line summaries.
    public func refresh() async {
        async let first: Void = refresh(.intelligence)
        async let second: Void = refresh(.automation)
        async let third: Void = refresh(.usage)
        async let fourth: Void = refresh(.projects)
        async let fifth: Void = refresh(.runbooks)
        async let sixth: Void = refresh(.features)
        async let seventh: Void = refresh(.programs)
        _ = await (first, second, third, fourth, fifth, sixth, seventh)
        // A cancelled reading asked for nothing it can vouch for: its pages stayed as they were, so Settings would read
        // a page it never received as one the computer no longer has, and close a section a panel had just opened.
        if !Task.isCancelled { read = true }
    }

    public func refresh(_ section: Section) async {
        switch section {
        case .intelligence: await readIntelligence()
        case .automation: await readAutomation()
        case .usage: await readUsage()
        case .projects: await readProjects()
        case .runbooks: await readRunbooks()
        case .programs: await readPrograms()
        case .features: await readFeatures()
        }
    }

    // MARK: - Intelligence

    private func readIntelligence() async {
        async let accounts = ask(.accounts), quota = ask(.quota), providers = ask(.providers), flagship = ask(.firstmateAccount)
        let devices = await readDevices()
        let own = [(Reading.accounts, await accounts), (.quota, await quota), (.providers, await providers)]
        let first = await flagship
        guard keep(own) else {
            if !away { intelligence = nil }
            return
        }
        take(.flagship, first, otherwise: .null)
        take(.devices, devices, otherwise: .null)
        buildIntelligence()
    }

    private func buildIntelligence() {
        guard let accounts = answers[.accounts], let quota = answers[.quota], let providers = answers[.providers] else { return }
        intelligence = page("intelligence", [
            "resetPanels": .bool(true),
            "accounts": accounts, "snapshot": quota, "providers": providers,
            "devices": .array(answers[.devices]?.list ?? []), "firstmateAccount": answers[.flagship] ?? .null,
            "home": .string(session.mac.name), "now": .number(Date().timeIntervalSince1970 * 1000),
        ], keeping: intelligence)
    }

    /// A reply can arrive while another Settings page or Home card is in front.
    public private(set) var resetAnswers: [String: PhoneIntelligencePage.StateLine] = [:]
    public func clearResetAnswer(_ key: String) { resetAnswers[key] = nil }

    /// Leaving Intelligence with these computers' accounts shown: an answer under an account that opens no review, its
    /// last reset used or use no longer allowed, has been seen and goes, since no next review would take it away.
    public func leftIntelligence(showing groups: [String]) {
        for group in intelligence?.groups ?? [] where groups.contains(group.id) {
            for row in group.rows where !canUseSavedReset || row.resets == nil { resetAnswers[row.resetKey(in: group.id)] = nil }
        }
    }

    public var canUseSavedReset: Bool { canChange && session.homeUsesSavedReset }

    private struct ResetAnswer: Decodable, Sendable {
        enum Outcome: String, Decodable, Sendable {
            case used, nothing = "nothing-to-reset", none = "none-left"
        }
        let outcome: Outcome
        let left: Int?

        func line(_ account: String) -> String {
            switch outcome {
            case .used:
                if let left { return PhoneMessages.accountsSavedResetUsed(account: account, count: left) }
                return PhoneMessages.accountsSavedResetUsedChecking(account: account)
            case .nothing: return PhoneMessages.accountsSavedResetNothing(account: account)
            case .none: return PhoneMessages.accountsSavedResetNoneLeft(account: account)
            }
        }
    }

    /// A phone never starts Codex's sign-in. A stale button must not spend a reset after the reading or access changed.
    public func useSavedReset(_ row: PhoneIntelligencePage.Row, in group: String) async {
        guard canUseSavedReset, let resets = row.resets,
              let current = intelligence?.groups.first(where: { $0.id == group })?.rows.first(where: { $0.id == row.id }),
              current.resets == resets else { return }
        let key = row.resetKey(in: group)
        await change(key) {
            var args: [Any] = [row.id]
            if let device = resets.deviceId { args.append(["deviceId": device]) }
            do {
                // Each of Codex's steps may take the computer a minute, past the wait that ends a connection.
                let result = try await self.session.request(.useSavedReset, args: args, as: ResetAnswer.self, waits: false)
                self.resetAnswers[key] = .init(text: result.line(row.name), danger: false)
                await self.readIntelligence()
            } catch PhoneError.refused(let reason) {
                // The home sends a refusal as words, not a sign-in code. Don't infer its cause from translated text.
                self.resetAnswers[key] = .init(text: reason + " " + PhoneMessages.settingsPhoneResetSignIn(computer: resets.computer), danger: true)
            } catch {
                self.resetAnswers[key] = .init(text: error.localizedDescription, danger: true)
            }
        }
    }

    /// The other computers that run work and their sign-ins, or null where the computer offers no Devices.
    private func readDevices() async -> Answer {
        switch await ask(.devicesShown) {
        case .value(let shown): shown["shown"].flag ? await ask(.deviceSignIns) : .value(.null)
        case .away: .away
        case .refused: .refused
        }
    }

    // MARK: - Automation

    private func readAutomation() async {
        // The projects a rule names come with the list, so a rule's page names its project as it opens.
        async let list = ask(.automations), names = ask(.automationProjects)
        let read = (await list, await names)
        guard keep([(.automations, read.0)]) else {
            if !away { automation = nil; rule = nil }
            return
        }
        take(.names, read.1, otherwise: .array([]))
        buildAutomation()
        if let ruleID { await readRule(ruleID) }
    }

    private func buildAutomation() {
        guard let list = answers[.automations] else { return }
        automation = page("automation", ["list": list, "home": .string(session.mac.name), "find": .string(automationFind)],
                          keeping: automation)
        buildRule()
    }

    public func findAutomation(_ words: String) {
        guard words != automationFind else { return }
        automationFind = words
        buildAutomation()
    }

    /// Opens one automation's page with what the list already says; reading Automation again adds what needs its
    /// next dates and its runs, so the page fills in and never says something it then takes back.
    public func openRule(_ id: String) {
        ruleID = id
        rule = nil
        ruleAnswers = nil
        buildRule()
    }

    public func closeRule() { ruleID = nil; rule = nil; ruleAnswers = nil }

    private func readRule(_ id: String) async {
        guard let saved = savedRule(id) else { return }
        // The rule's id beside its schedule, so an hourly rule's dates start at its own next run, as its Next run says.
        let named = session.homePreviewsRule
        async let dates = ask(.automationPreview, [(try? saved["spec"].foundation) ?? [:]] + (named ? [["rule": id]] : []))
        async let runs = ask(.automationHistory, [id])
        // Only a rule that listens to an integration names one.
        let integrations: Answer = saved["spec"]["kind"].text == "event" ? await ask(.integrations) : .value(.null)
        let read = (await dates, await runs)
        guard ruleID == id else { return }
        var held = ruleAnswers?.id == id ? ruleAnswers! : (id: id, dates: PhoneJSON.null, runs: PhoneJSON.null)
        if case .value(let value) = read.0 { held.dates = value["dates"] }
        if case .value(let value) = read.1 { held.runs = value }
        ruleAnswers = held
        take(.integrations, integrations, otherwise: .null)
        buildRule()
    }

    private func savedRule(_ id: String) -> PhoneJSON? {
        answers[.automations]?["rules"].list.first { $0["id"].text == id }
    }

    private func buildRule() {
        guard let ruleID else { return }
        // A rule deleted on the computer leaves its page.
        guard let saved = savedRule(ruleID) else { rule = nil; return }
        let held = ruleAnswers?.id == ruleID ? ruleAnswers : nil
        rule = page("automationRule", [
            "rule": saved, "dates": held?.dates ?? .null, "runs": held?.runs ?? .null,
            "projects": answers[.names] ?? .array([]), "integrations": answers[.integrations] ?? .null,
            "home": .string(session.mac.name), "now": .number(Date().timeIntervalSince1970 * 1000),
        ], keeping: rule?.id == ruleID ? rule : nil)
    }

    /// Pause or Resume, as the computer's own button does.
    public func setRule(_ id: String, _ action: String) async {
        await change(id) {
            _ = try await self.session.request(.automationState, args: [id, action], as: PhoneJSON.self)
            await self.readAutomation()
        }
    }

    /// Applies a project file's change to its rule at the commit the page showed (docs/project-files.md, "Apply").
    public func applyRule(_ id: String, _ commit: String) async {
        await change(id) {
            _ = try await self.session.request(.automationApply, args: [id, commit], as: PhoneJSON.self)
            await self.readAutomation()
        }
    }

    public func pauseAll() async {
        await change("pause-all") {
            _ = try await self.session.request(.automationPauseAll, as: PhoneJSON.self)
            await self.readAutomation()
        }
    }

    /// Turns the open draft on with the save its review showed.
    public func turnOn() async -> Bool {
        guard let rule, let save = rule.review?.save, let body = try? save.foundation else { return false }
        return await change(rule.id) {
            _ = try await self.session.request(.automationSave, args: [body], as: PhoneJSON.self)
            await self.readAutomation()
        }
    }

    // MARK: - Usage

    private func readUsage() async {
        let period = usagePeriod
        let answer = await ask(.usageSummary, [["period": period, "scope": "all"]])
        guard period == usagePeriod else { return }
        guard keep([(.summary, answer)]) else {
            if !away { usage = nil }
            return
        }
        buildUsage()
    }

    private func buildUsage() {
        guard let summary = answers[.summary] else { return }
        usage = page("usage", ["summary": summary, "unit": .string(usageUnit), "home": .string(session.mac.name)], keeping: usage)
    }

    public func setUsage(period: String) async {
        guard period != usagePeriod else { return }
        usagePeriod = period
        await readUsage()
    }

    /// The other unit is another reading of the same answer: nothing is asked again.
    public func setUsage(unit: String) {
        guard unit != usageUnit else { return }
        usageUnit = unit
        buildUsage()
    }

    // MARK: - Projects

    private func readProjects() async {
        // The projects the repositories belong to come with them, so a project of several reads as one group.
        async let repos = ask(.projects), folder = ask(.projectsFolder), names = ask(.automationProjects)
        async let accounts = ask(.accounts)
        let devices = await readDevices()
        let (own, place, groups) = (await repos, await folder, await names)
        guard keep([(.repos, own)]) else {
            if !away { projects = nil }
            return
        }
        take(.folder, place, otherwise: .null)
        take(.names, groups, otherwise: .array([]))
        take(.devices, devices, otherwise: .null)
        take(.projectAccounts, await accounts, otherwise: .array([]))
        buildProjects()
    }

    private func buildProjects() {
        guard let repos = answers[.repos] else { return }
        projects = page("projects", [
            "repos": repos, "projects": answers[.names] ?? .array([]), "folder": answers[.folder]?["path"] ?? .null,
            "devices": answers[.devices] ?? .null, "accounts": answers[.projectAccounts] ?? .array([]),
            "home": .string(session.mac.name),
        ], keeping: projects)
    }

    /// One standing choice of a project, saved through the computer's own project settings.
    public func configure(_ id: String, _ patch: [String: Any]) async {
        await change(id) {
            _ = try await self.session.request(.projectConfigure, args: [id, patch], as: PhoneJSON.self)
            await self.readProjects()
        }
    }

    // MARK: - Runbooks

    private func readRunbooks() async {
        guard keep([(.books, await ask(.runbooks))]) else {
            if !away { runbooks = nil }
            return
        }
        buildRunbooks()
    }

    private func buildRunbooks() {
        guard let books = answers[.books] else { return }
        runbooks = page("runbooks", ["books": books, "home": .string(session.mac.name), "find": .string(runbooksFind)],
                        keeping: runbooks)
    }

    public func findRunbooks(_ words: String) {
        guard words != runbooksFind else { return }
        runbooksFind = words
        buildRunbooks()
    }

    public func setRunbook(_ id: String, on: Bool) async {
        await change(id) {
            let books = try await self.session.request(.runbookSet, args: [id, on], as: PhoneJSON.self)
            self.answers[.books] = books
            self.buildRunbooks()
        }
    }

    /// Applies a project runbook's waiting change at the commit its row shows; the computer refuses one that moved since.
    public func applyRunbook(_ id: String, commit: String) async {
        await change(id) {
            let books = try await self.session.request(.runbookApply, args: [id, commit], as: PhoneJSON.self)
            self.answers[.books] = books
            self.buildRunbooks()
        }
    }

    /// An added runbook's Update, Turn back on or Remove. An Update that changed nothing says so in the page's words.
    public func pressAdded(_ book: String, _ press: PhoneRunbooksPage.Press) async {
        await change(book) {
            switch press.kind {
            case .update:
                let answer = try await self.session.request(.addedUpdate, args: [press.id], as: UpdateAnswer.self)
                if answer.went == "refused" { self.problem = press.refused }
            case .turnOn: _ = try await self.session.request(.addedTurnOn, args: [press.id], as: PhoneJSON.self)
            case .remove: _ = try await self.session.request(.runbookRemove, args: [press.id], as: PhoneJSON.self)
            }
            await self.readRunbooks()
        }
    }

    private struct UpdateAnswer: Decodable { let went: String }

    // MARK: - Programs

    /// What the computer read last, which runs nothing there: a reading asks every computer and takes seconds.
    private func readPrograms() async {
        let answer = await ask(.programs, ["held"])
        guard keep([(.programs, answer)]) else {
            if !away { programs = nil; program = nil } else { buildPrograms() }
            return
        }
        buildPrograms()
    }

    /// Whether a press on Refresh would ask anything now.
    public var asksPrograms: Bool { session.contact == "in-reach" && !readingPrograms }

    /// Has the computer run its list again, as its own Programs does when it opens and at each Refresh. The last
    /// reading stays up until the answer, and after one that fails. Out of reach it asks nothing and words the last
    /// reading again, whose line then says so.
    public func askPrograms(pressed: Bool = false) async {
        guard asksPrograms else { buildPrograms(); return }
        readingPrograms = true; refreshingPrograms = pressed
        buildPrograms()
        // A list waiting on a computer out of reach takes up to a minute, which is no sign that this computer stopped
        // answering, so the session's own answer clock leaves this ask out.
        let answer: Answer
        do { answer = .value(try await session.request(.programs, args: ["fresh"], as: PhoneJSON.self, waits: false)) }
        catch PhoneError.unavailable { answer = .away }
        catch is CancellationError { answer = .away }
        catch { answer = .refused }
        readingPrograms = false; refreshingPrograms = false
        switch answer {
        case .value(let value): answers[.programs] = value; programsFailedAt = nil
        case .refused: programsFailedAt = Date()
        case .away: break
        }
        buildPrograms()
    }

    public func findPrograms(_ words: String) {
        guard words != programsFind else { return }
        programsFind = words
        buildPrograms()
    }

    public func openProgram(_ id: String) { programID = id; program = nil; buildProgram() }

    public func closeProgram() { programID = nil; program = nil }

    private func buildPrograms() {
        guard let view = answers[.programs] else { return }
        // A computer with no list installed offers no section, as its own Settings does.
        guard view["installed"].flag else { programs = nil; program = nil; return }
        programs = page("programs", [
            "view": view, "find": .string(programsFind), "home": .string(session.mac.name),
            "now": .number(Date().timeIntervalSince1970 * 1000), "reading": .bool(readingPrograms),
            "away": .bool(!["in-reach", "reaching"].contains(session.contact)),
            "askFailedAt": programsFailedAt.map { .number($0.timeIntervalSince1970 * 1000) } ?? .null,
        ], keeping: programs)
        buildProgram()
    }

    private func buildProgram() {
        guard let programID, let view = answers[.programs] else { return }
        let last = program?.id == programID ? PhoneProgramPage.Answer(program: program) : nil
        program = page("program", ["view": view, "id": .string(programID)], keeping: last)?.program
    }

    // MARK: - Features

    private func readFeatures() async {
        guard keep([(.features, await ask(.forkFeatures))]) else {
            if !away { features = nil; feature = nil }
            return
        }
        buildFeatures()
    }

    public func findFeatures(_ words: String) {
        guard words != featuresFind else { return }
        featuresFind = words
        buildFeatures()
    }

    public func openFeature(_ id: String) { featureID = id; feature = nil; buildFeature() }

    /// Stars or unstars a feature on the computer, as its own Settings → Features does; the computer answers the list
    /// again with its stars, so every window and this phone show the same ones.
    public func setStar(_ feature: PhoneFeaturePage, on: Bool) async {
        await change(feature.id) {
            let areas = try await self.session.request(.forkStar, args: [feature.title, on], as: PhoneJSON.self)
            self.answers[.features] = areas
            self.buildFeatures()
        }
    }

    public func closeFeature() { featureID = nil; feature = nil }

    private func buildFeatures() {
        guard let areas = answers[.features] else { return }
        features = page("features", ["areas": areas, "find": .string(featuresFind)], keeping: features)
        buildFeature()
    }

    private func buildFeature() {
        guard let featureID, let areas = answers[.features] else { return }
        let last = feature?.id == featureID ? PhoneFeaturePage.Answer(feature: feature) : nil
        feature = page("feature", ["areas": areas, "id": .string(featureID)], keeping: last)?.feature
    }

    // MARK: - Reading and changing

    private func ask(_ channel: PhoneRequest, _ args: [Any] = []) async -> Answer {
        do { return .value(try await session.request(channel, args: args, as: PhoneJSON.self)) }
        catch PhoneError.unavailable { return .away }
        catch is CancellationError { return .away }
        catch { return .refused }
    }

    /// Keeps a page's own answers when every one came. One refused leaves the page unread; one out of reach leaves
    /// the last reading as it was.
    private func keep(_ read: [(Reading, Answer)]) -> Bool {
        away = false
        var values: [(Reading, PhoneJSON)] = []
        for (reading, answer) in read {
            switch answer {
            case .value(let value): values.append((reading, value))
            case .away: away = true
            case .refused:
                for (reading, _) in read { answers[reading] = nil }
                return false
            }
        }
        if away { return false }
        for (reading, value) in values { answers[reading] = value }
        return true
    }

    /// An answer a page can do without: refused, it reads as `otherwise`; out of reach, the last one stays.
    private func take(_ reading: Reading, _ answer: Answer, otherwise: PhoneJSON) {
        switch answer {
        case .value(let value): answers[reading] = value
        case .refused: answers[reading] = otherwise
        case .away: if answers[reading] == nil { answers[reading] = otherwise }
        }
    }

    private func page<Page: Decodable>(_ name: String, _ input: [String: PhoneJSON], keeping last: Page?) -> Page? {
        guard let words else { return nil }
        return (try? words.page(name, input, as: Page.self)) ?? last
    }

    @discardableResult
    private func change(_ id: String, _ work: @escaping @MainActor () async throws -> Void) async -> Bool {
        guard session.canChange, !changing.contains(id) else { return false }
        changing.insert(id); problem = nil
        defer { changing.remove(id) }
        do { try await work(); return true }
        catch is CancellationError { return false }
        catch { problem = error.localizedDescription; return false }
    }
}
