package com.getinfinitary.kit

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/**
 * INF-623, the captain's words: "we get an update update notice and we can click update directly ... to update the
 * underlying harnesses. ... I want it in infinitary." The phone reads the computers' programs as the desktop does and
 * asks the same Update, as the iPhone's `PhoneProgramUpdatesTests` hold it.
 */
class PhoneProgramUpdatesTest {
    @Before fun words() = EnglishWords.use()

    /**
     * The list the first mate's computer answered in the desktop journey (tests/e2e/program-updates.spec.ts): its own
     * Claude Code and agy behind, Codex current, a computer with Claude Code one release behind, one too old to say. Old
     * Mac is moved ahead of Build Mac, so the order checked is the table's own, not the answer's.
     */
    private val answered =
        """{"computers":[{"deviceId":null,"name":"ZM4","programs":[{"program":"claude-code","name":"Claude Code","version":"1.0.0","newest":"2.1.235","minimum":"2.1.234","offered":true},{"program":"antigravity-cli","name":"Antigravity CLI","version":"1.6.1","newest":"1.6.2","minimum":"1.5.1","offered":true},{"program":"codex-cli","name":"Codex CLI","version":"0.179.0","newest":"0.179.0","minimum":"0.143.0","offered":false}]},{"deviceId":"75c8fd50-7fdb-4944-8f53-1725c52a58fa","name":"Old Mac","needsInfinitary":true,"programs":[]},{"deviceId":"3c30dea7-ae53-4787-978c-b0941411adfe","name":"Build Mac","programs":[{"program":"claude-code","name":"Claude Code","version":"2.1.234","newest":"2.1.235","minimum":"2.1.234","offered":true}]}]}"""

    @Test fun listsEveryComputerAndAsksForEachOneThatCanTakeAnUpdate() {
        val updates = PhoneProgramUpdates.read(PhoneJson.parse(answered))
        assertEquals(listOf("ZM4", "Build Mac", "Old Mac"), updates.listed.map { it.name })
        assertEquals(listOf("claude-code", "antigravity-cli"), updates.listed[0].programs.map { it.program })
        assertEquals("Update 2 computers?", updates.title)
        assertEquals("3 program updates", updates.subline)
        assertEquals("Antigravity CLI 1.6.1 → 1.6.2", PhoneProgramUpdates.line(updates.listed[0].programs[1]))
        assertTrue(updates.canUpdate)
        assertEquals(
            PhoneJson.parse("""{"computers":[{"deviceId":null},{"deviceId":"3c30dea7-ae53-4787-978c-b0941411adfe"}]}"""),
            updates.request,
        )
    }

    /** An updater that finished and left the version where it was says so, never "Updated to". */
    @Test fun anUpdaterThatChangedNothingSaysSo() {
        val row = PhoneProgramUpdates.Program(
            program = "codex-cli", name = "Codex CLI", version = "0.178.0", newest = "0.179.0", offered = false, step = "updated",
        )
        assertEquals("Its updater finished and left 0.178.0 in place", PhoneProgramUpdates.step(row))
    }
}
