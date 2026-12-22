import Foundation

/// INF-6951, the captain's approved plan: while a crewmate's summary is open, or crew browsing selects one, the scene
/// lights that crewmate's project on every computer and every other crewmate keeps a quarter of its light, as the
/// desktop's project focus does. Nothing moves for it. A port of the desktop's src/renderer/src/character/crew/focusLight.ts
/// (`restedLight`, `lightTarget`, `inSpotlight`, `lightFrame`); the quarter is the desktop's own value, carried in the scene data.
///
/// The Home orbits panel the captain approved (INF-571) adds the look's spotlight: the home computer's choice of which crew
/// stay in full light dims every crewmate outside it to the same quarter, whatever the focus, so the phone draws the
/// home's scene as the home does. A crewmate it keeps follows the focus as before; suns and organization marks answer
/// to the focus alone.
enum PhoneFocusLight {
    static var outOfFocus: Double { CharacterCatalog.shared.focus["outOfFocusLight"]! }

    /// The project in light: the project of the crewmate rested on when the board names one, else `held` (nil lights everyone).
    static func project(held: String?, rested: String?) -> String? {
        guard let rested, !rested.isEmpty else { return held }
        return rested
    }

    /// The light a crewmate is headed for: full in the lit project, with no project lit, or with no project known.
    static func target(lit: String?, project: String?) -> Double {
        guard let lit, let project, !project.isEmpty else { return 1 }
        return project == lit ? 1 : outOfFocus
    }

    /// Whether the spotlight keeps a crewmate in full light. `working` and `waiting` are the facts the scene already
    /// draws, the hot solid and the Waiting on you beacon (the Tasks panel's own group), so a crewmate leaves the
    /// needs-you light only as its beacon fades out. Any other value, or none, keeps everyone, as an older home means.
    static func inSpotlight(_ spotlight: String?, working: Bool, waiting: Bool) -> Bool {
        switch spotlight {
        case "working": working
        case "needs-you": waiting
        default: true
        }
    }

    /// Each crewmate's light by task id, moved toward its target by `elapsed` of a `duration` move (seconds; zero is a
    /// cut, as under Reduce Motion). A member the spotlight leaves out heads for the quarter whatever is lit, over the same
    /// move, so a spotlight change and a focus change ease alike. A crewmate gone from `crew` lets its light go. Returns
    /// whether any light still moves.
    @discardableResult
    static func step(_ crew: [(id: String, project: String?, kept: Bool)], lit: String?, state: inout [String: Double],
                     elapsed: Double, duration: Double) -> Bool {
        let span = 1 - outOfFocus
        let move = duration <= 0 ? 1 : min(1, max(0, elapsed) / duration)
        var present = Set<String>(), moving = false
        for member in crew where present.insert(member.id).inserted {
            let target = member.kept ? target(lit: lit, project: member.project) : outOfFocus
            let was = state[member.id] ?? target
            let light = abs(target - was) <= move * span ? target : was + (target > was ? 1 : -1) * move * span
            state[member.id] = light
            if light != target { moving = true }
        }
        for id in state.keys where !present.contains(id) { state[id] = nil }
        return moving
    }

    /// Each sun's glow by its group id, moved toward full while its project is lit and toward none otherwise by
    /// `elapsed` of a `duration` move, as the desktop's `lightFrame` eases a sun's glow: no sun glows at rest. Returns
    /// whether any glow still moves.
    @discardableResult
    static func glow(_ suns: [(id: String, lit: Bool)], state: inout [String: Double], elapsed: Double, duration: Double) -> Bool {
        let move = duration <= 0 ? 1 : min(1, max(0, elapsed) / duration)
        var present = Set<String>(), moving = false
        for sun in suns where present.insert(sun.id).inserted {
            let target = sun.lit ? 1.0 : 0
            let was = state[sun.id] ?? target
            let glow = abs(target - was) <= move ? target : was + (target > was ? 1 : -1) * move
            state[sun.id] = glow
            if glow != target { moving = true }
        }
        for id in state.keys where !present.contains(id) { state[id] = nil }
        return moving
    }
}
