import XCTest
@testable import Infinitary

/// INF-6951, the captain's approved plan: while a crewmate's summary is open the phone's scene lights that crewmate's
/// project on every computer with the desktop's own light. The Home orbits panel the captain approved (INF-571) adds the
/// look's spotlight: crew outside it keep the same quarter whatever is lit, and the phone draws the home's choice as the
/// home does. The readings are the desktop's focusLight.ts for one board of two computers and two projects, its crew at
/// work or waiting on the captain, as summaries open, move and close and the spotlight changes
/// (scripts/generate-phone-scene.ts). Kun's design pass on the fork's features, row 46, which the captain answered yes,
/// drops a sun's resting glow: each step also holds each project's sun's glow, which shows only while it is lit.
final class PhoneFocusLightTests: XCTestCase {
    func testThePhonesLightMatchesTheDesktopsForOneBoard() throws {
        struct Step: Decodable {
            let held: String?; let rested: String?; let spotlight: String; let elapsedMs: Double; let light: [String: Double]
            let glow: [String: Double]
        }
        struct Crewmate: Decodable { let working: Bool; let waiting: Bool }
        struct Readings: Decodable { let projects: [String: String]; let crew: [String: Crewmate]; let durationMs: Double; let steps: [Step] }
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "PhoneFocusLight.generated", withExtension: "json"))
        let readings = try JSONDecoder().decode(Readings.self, from: Data(contentsOf: url))
        let ids = readings.steps[0].light.keys.sorted()
        let suns = readings.steps[0].glow.keys.sorted()
        var state: [String: Double] = [:], glows: [String: Double] = [:]
        for (index, step) in readings.steps.enumerated() {
            let lit = PhoneFocusLight.project(held: step.held, rested: step.rested.flatMap { readings.projects[$0] })
            let crew = try ids.map { id in
                let facts = try XCTUnwrap(readings.crew[id], "\(id) has no facts")
                return (id: id, project: readings.projects[id],
                        kept: PhoneFocusLight.inSpotlight(step.spotlight, working: facts.working, waiting: facts.waiting))
            }
            PhoneFocusLight.step(crew, lit: lit, state: &state, elapsed: step.elapsedMs / 1000, duration: readings.durationMs / 1000)
            for (id, light) in step.light {
                XCTAssertEqual(try XCTUnwrap(state[id]), light, accuracy: 0.000001, "step \(index), \(step.spotlight), \(id)")
            }
            PhoneFocusLight.glow(suns.map { (id: $0, lit: $0 == lit) }, state: &glows, elapsed: step.elapsedMs / 1000,
                                 duration: readings.durationMs / 1000)
            for (id, glow) in step.glow {
                XCTAssertEqual(try XCTUnwrap(glows[id]), glow, accuracy: 0.000001, "step \(index), the sun of \(id)")
            }
        }
    }
}
