import CoreGraphics
import InfinitaryKit

/// Grouping the crew animation (docs/crew-orbits.md, "Grouping the crew"), by project or not at all as this device's
/// Appearance chooses (`PhoneCrewGrouping`): a port of the desktop's src/renderer/src/character/crew/crewGroups.ts
/// (`groupPlanOf`, `groupOf`, `unitOf`) and projectSeats.ts (`organizationRing`), replayed against that rule's own readings in PhoneCrewGroupsTests.
///
/// - A crewmate whose computer is away (out of reach, or not known to be in reach) stays in that computer's frozen group,
///   whatever the grouping.
/// - With no grouping, every other crewmate sits with the first mate.
/// - By project, the built-in projects, Scratch and the app's own workspace, always sit with the first mate.
/// - So does the middle project: the only project of the person's own with crew, else the phone's project focus
///   (`PhoneProjectFocus`), else none.
/// - Every other crewmate sits in its project's group.
/// - A crewmate whose project the board does not name yet keeps its computer's group.
enum PhoneCrewGroups {
    static let home = "home"
    /// A project group's id is this, then the project's id: never a computer's id.
    static let prefix = "project:"
    /// An organization's place is this, then its id: never a computer's or a project group's.
    static let organizationPrefix = "organization:"

    /// Between two crews in an organization's ring, in desktop scene pixels (the desktop's `ORGANIZATION_GAP_PX`).
    static let organizationGap = 26.0

    struct Project: Equatable {
        let id: String; let name: String; let builtIn: Bool
        var organization: PhoneBoard.Project.Organization? = nil
        /// The place its group takes: its own, or the one every project of its organization shares.
        var unit: String { organization.map { PhoneCrewGroups.organizationPrefix + $0.id } ?? prefix + id }
    }
    struct Crew: Equatable { let id: String; let computer: String; let away: Bool }
    struct Group: Equatable {
        let id: String; let name: String; let unit: String
        /// Its organization's name; nil for a project with none.
        var organization: String? = nil
    }
    struct Plan: Equatable {
        /// Every crewmate in reach sits with the first mate (`none`), or each by its project.
        var none = false
        /// The project that orbits the first mate at full size, or none.
        let middle: String?
        /// The project groups that hold crew, in the board's order.
        let groups: [Group]
    }

    /// Scratch (no repository) or the app's own workspace (a `personal` repository), as the desktop's `builtInProject`.
    static func builtIn(_ project: PhoneBoard.Project) -> Bool { project.repo == nil || project.repo?.kind == "personal" }

    /// The plan for this roster, or nil for grouping by computer: the choice is by computer, or by project while the
    /// board names no projects. No grouping needs no board.
    static func plan(grouping: String, projects: [Project], projectOf: (String) -> String?, focus: String?, crew: [Crew]) -> Plan? {
        if grouping == "none" { return Plan(none: true, middle: nil, groups: []) }
        guard grouping == "project", !projects.isEmpty else { return nil }
        let byID = Dictionary(projects.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        var own = Set<String>()
        for member in crew where !member.away {
            if let project = byID[projectOf(member.id) ?? ""], !project.builtIn { own.insert(project.id) }
        }
        let focused = focus.flatMap { byID[$0] }
        let middle = own.count == 1 ? own.first : focused.flatMap { $0.builtIn ? nil : $0.id }
        return Plan(middle: middle, groups: projects.filter { own.contains($0.id) && $0.id != middle }
            .map { Group(id: prefix + $0.id, name: $0.name, unit: $0.unit, organization: $0.organization?.name) })
    }

    /// The small ring an organization's crews share, the first at the top: how far each center stands from the middle,
    /// how far the whole reaches, how far straight down it does, and each center. The smallest on which no two crews come
    /// closer than `gap`; one crew alone sits in the middle.
    static func organizationRing(_ radii: [Double], gap: Double) -> (ring: Double, reach: Double, below: Double, at: [CGPoint]) {
        let n = radii.count
        var ring = 0.0
        for i in 0..<n {
            for j in (i + 1)..<max(n, i + 1) {
                ring = max(ring, (radii[i] + radii[j] + gap) / (2 * sin(.pi * Double(min(j - i, n - j + i)) / Double(n))))
            }
        }
        let at = (0..<n).map { i -> CGPoint in
            let angle = (Double(i) / Double(n) * 2 - 0.5) * .pi
            return CGPoint(x: ring * cos(angle), y: ring * sin(angle))
        }
        return (ring, ring + (radii.max() ?? 0), max(ring, zip(at, radii).map { Double($0.y) + $1 }.max() ?? 0), at)
    }

    /// The group a crewmate sits in under `plan`; by project, a project the board does not name keeps its computer.
    static func group(_ plan: Plan, projects: [Project], projectOf: (String) -> String?, _ member: Crew) -> String {
        if member.away { return member.computer }
        if plan.none { return home }
        guard let project = projects.first(where: { $0.id == projectOf(member.id) }) else { return member.computer }
        return project.builtIn || project.id == plan.middle ? home : prefix + project.id
    }

    /// Each active crewmate's group on this board, by task id, and the plan; nil groups everyone by computer.
    static func read(board: PhoneBoard?, tasks: [PhoneTask], presence: [PhoneComputerPresence], grouping: String,
                     focus: String? = nil)
        -> (plan: Plan, groups: [String: String])? {
        guard let board else { return nil }
        let projects = board.projects.map { Project(id: $0.id, name: $0.name, builtIn: builtIn($0), organization: $0.organization) }
        let projectOf = Dictionary(tasks.map { ($0.id, $0.projectId) }, uniquingKeysWith: { first, _ in first })
        let crew = tasks.map { task -> Crew in
            let computer = PhoneSceneRoster.computerID(task)
            return Crew(id: task.id, computer: computer,
                        away: computer != home && presence.first { $0.id == computer }?.inReach != true)
        }
        guard let plan = plan(grouping: grouping, projects: projects, projectOf: { projectOf[$0] }, focus: focus, crew: crew)
        else { return nil }
        return (plan, Dictionary(crew.map { ($0.id, group(plan, projects: projects, projectOf: { projectOf[$0] }, $0)) },
                                 uniquingKeysWith: { first, _ in first }))
    }
}
