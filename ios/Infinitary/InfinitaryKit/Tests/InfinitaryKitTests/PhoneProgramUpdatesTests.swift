import Foundation
import Testing
@testable import InfinitaryKit

/// INF-623, the captain's words: "we get an update update notice and we can click update directly ... to update the
/// underlying harnesses. ... I want it in infinitary." The phone reads the computers' programs as the desktop does and
/// asks the same Update.
struct PhoneProgramUpdatesTests {
    /// The list the first mate's computer answered in the desktop journey (tests/e2e/program-updates.spec.ts): its own
    /// Claude Code and agy behind, Codex current, a computer with Claude Code one release behind, one too old to say. Old
    /// Mac is moved ahead of Build Mac, so the order checked is the table's own, not the answer's.
    private let answered = #"{"computers":[{"deviceId":null,"name":"ZM4","programs":[{"program":"claude-code","name":"Claude Code","version":"1.0.0","newest":"2.1.235","minimum":"2.1.234","offered":true},{"program":"antigravity-cli","name":"Antigravity CLI","version":"1.6.1","newest":"1.6.2","minimum":"1.5.1","offered":true},{"program":"codex-cli","name":"Codex CLI","version":"0.179.0","newest":"0.179.0","minimum":"0.143.0","offered":false}]},{"deviceId":"75c8fd50-7fdb-4944-8f53-1725c52a58fa","name":"Old Mac","needsInfinitary":true,"programs":[]},{"deviceId":"3c30dea7-ae53-4787-978c-b0941411adfe","name":"Build Mac","programs":[{"program":"claude-code","name":"Claude Code","version":"2.1.234","newest":"2.1.235","minimum":"2.1.234","offered":true}]}]}"#

    @Test func listsEveryComputerAndAsksForEachOneThatCanTakeAnUpdate() throws {
        let updates = try JSONDecoder().decode(PhoneProgramUpdates.self, from: Data(answered.utf8))
        #expect(updates.listed.map(\.name) == ["ZM4", "Build Mac", "Old Mac"])
        #expect(updates.listed[0].programs.map(\.program) == ["claude-code", "antigravity-cli"])
        #expect(updates.title == "Update 2 computers?")
        #expect(updates.subline == "3 program updates")
        #expect(PhoneProgramUpdates.line(updates.listed[0].programs[1]) == "Antigravity CLI 1.6.1 → 1.6.2")
        #expect(updates.canUpdate)
        let asked = try #require(updates.request)
        let body = try JSONSerialization.data(withJSONObject: asked, options: [.sortedKeys])
        #expect(String(decoding: body, as: UTF8.self)
            == #"{"computers":[{"deviceId":null},{"deviceId":"3c30dea7-ae53-4787-978c-b0941411adfe"}]}"#)
    }

    /// INF-1516, the captain's pick for where the phone says so: "A dot on the gear", with the count in words on the
    /// computer's row in Settings, while an update is offered or runs and at no other time.
    @Test func theGearAndTheComputersRowSayWhatIsOfferedOrRunningAndOtherwiseNothing() throws {
        var updates = try JSONDecoder().decode(PhoneProgramUpdates.self, from: Data(answered.utf8))
        #expect(updates.notice == "3 program updates available")
        for computer in updates.computers.indices {
            for program in updates.computers[computer].programs.indices { updates.computers[computer].programs[program].offered = false }
        }
        updates.computers[0].programs[0].step = "updating"
        #expect(updates.notice == "Updating…")
        updates.computers[0].programs[0].step = "updated"
        #expect(updates.notice == nil)
    }

    /// An updater that finished and left the version where it was says so, never "Updated to".
    @Test func anUpdaterThatChangedNothingSaysSo() {
        let row = PhoneProgramUpdates.Program(program: "codex-cli", name: "Codex CLI", version: "0.178.0", newest: "0.179.0",
                                              offered: false, step: "updated")
        #expect(PhoneProgramUpdates.step(row) == "Its updater finished and left 0.178.0 in place")
    }
}
