package com.getinfinitary.app

import android.app.Application
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import com.getinfinitary.kit.PhoneContract
import com.getinfinitary.kit.PhoneJson
import com.getinfinitary.kit.PhoneRequest
import com.getinfinitary.kit.StandInComputer
import com.getinfinitary.kit.text
import com.github.takahirom.roborazzi.captureScreenRoboImage
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * INF-623, the captain's words: "we get an update update notice and we can click update directly ... to update the
 * underlying harnesses. ... I want it in infinitary." The phone shows the programs the crew runs under the message box
 * and on the computer's page in Settings, and Update asks the same Update as the desktop's notice (docs/android.md,
 * "Updating the programs the crew runs").
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(application = Application::class, sdk = [35], qualifiers = "w411dp-h891dp-xxhdpi")
class PhoneProgramUpdatesScreensTest : PhoneScreenFixture() {
    private val served = mutableMapOf(
        PhoneRequest.`programUpdates`.raw to PhoneJson.parse(OFFERED),
        PhoneRequest.`programUpdatesUpdate`.raw to PhoneJson.parse(UPDATING),
    )
    private val computer = StandInComputer(served)

    @Test fun theLineUnderTheMessageBoxOpensTheTableAndUpdateAsksForEveryComputer() {
        inReach(computer, changes = listOf(PhoneContract.programUpdates))
        until { computer.answer(); compose.onAllNodesWithTag("program-updates-line").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithTag("program-updates-line").assertTextEquals("3 program updates available")
        picture("program-updates-line")
        compose.onNodeWithTag("program-updates-open").performClick()
        compose.onNodeWithTag("program-updates-title").assertTextEquals("Update 2 computers?")
        compose.onNodeWithTag("program-computer-75c8fd50-7fdb-4944-8f53-1725c52a58fa").assertIsDisplayed()
        screen("program-updates-dialog")
        compose.onNodeWithTag("program-updates-update").performClick()
        until { computer.answer(); computer.invokes.any { it["channel"].text == PhoneRequest.`programUpdatesUpdate`.raw } }
        val asked = computer.invokes.first { it["channel"].text == PhoneRequest.`programUpdatesUpdate`.raw }["args"]
        assertEquals(
            PhoneJson.parse("""[{"computers":[{"deviceId":null},{"deviceId":"3c30dea7-ae53-4787-978c-b0941411adfe"}]}]"""),
            asked,
        )
        // The computer answers Update at once with the updates under way, as the desktop's computer does, and its next
        // status read with them done: the dialog reads it a second later, not after the minute it rests between reads.
        served[PhoneRequest.`programUpdates`.raw] = PhoneJson.parse(UPDATED)
        until { compose.onAllNodesWithTag("program-updates-update").fetchSemanticsNodes().any { it.text() == "Updating…" } }
        until { computer.answer(); compose.onAllNodesWithTag("program-update-antigravity-cli").fetchSemanticsNodes().any { node -> node.text() == "Antigravity CLI 1.6.2 Updated to 1.6.2" } }
        screen("program-updates-dialog-updated")
    }

    @Test fun theComputersPageInSettingsShowsTheRow() {
        inReach(computer, changes = listOf(PhoneContract.programUpdates))
        compose.onNodeWithTag("settings-button").performClick()
        compose.onNodeWithTag("settings-computer").performClick()
        // The row stands from the start with no words; the computer's answer fills them in.
        until { computer.answer(); compose.onAllNodesWithTag("program-updates-status").fetchSemanticsNodes().any { it.text() == "3 program updates" } }
        compose.onNodeWithTag("settings-sheet").performScrollToNode(hasTestTag("program-updates-open"))
        picture("program-updates-row")
    }

    /** The dialog is in its own window, which only a picture of the whole screen holds. */
    private fun screen(name: String) {
        compose.waitForIdle()
        captureScreenRoboImage(File("build/outputs/roborazzi", "$name.png").path)
    }

    private fun androidx.compose.ui.semantics.SemanticsNode.text(): String =
        (config.getOrElseNullable(androidx.compose.ui.semantics.SemanticsProperties.Text) { null } ?: emptyList())
            .joinToString(" ") { it.text }

    private companion object {
        /**
         * The list the first mate's computer answered in the desktop journey (tests/e2e/program-updates.spec.ts), as
         * the kit's `PhoneProgramUpdatesTest` reads it: its own Claude Code and agy behind, Codex current, a computer
         * with Claude Code one release behind, and one too old to say.
         */
        const val OFFERED =
            """{"computers":[{"deviceId":null,"name":"ZM4","programs":[{"program":"claude-code","name":"Claude Code","version":"1.0.0","newest":"2.1.235","minimum":"2.1.234","offered":true},{"program":"antigravity-cli","name":"Antigravity CLI","version":"1.6.1","newest":"1.6.2","minimum":"1.5.1","offered":true},{"program":"codex-cli","name":"Codex CLI","version":"0.179.0","newest":"0.179.0","minimum":"0.143.0","offered":false}]},{"deviceId":"75c8fd50-7fdb-4944-8f53-1725c52a58fa","name":"Old Mac","needsInfinitary":true,"programs":[]},{"deviceId":"3c30dea7-ae53-4787-978c-b0941411adfe","name":"Build Mac","programs":[{"program":"claude-code","name":"Claude Code","version":"2.1.234","newest":"2.1.235","minimum":"2.1.234","offered":true}]}]}"""

        /** The same list as Update answers it, with each offered program's update under way. */
        val UPDATING = OFFERED.replace(""""offered":true}""", """"offered":true,"step":"updating"}""")

        /** The same list once every offered update ran, as the journey's computer answered it. */
        const val UPDATED =
            """{"computers":[{"deviceId":null,"name":"ZM4","programs":[{"program":"claude-code","name":"Claude Code","version":"2.1.235","newest":"2.1.235","minimum":"2.1.234","offered":false,"step":"updated"},{"program":"antigravity-cli","name":"Antigravity CLI","version":"1.6.2","newest":"1.6.2","minimum":"1.5.1","offered":false,"step":"updated"},{"program":"codex-cli","name":"Codex CLI","version":"0.179.0","newest":"0.179.0","minimum":"0.143.0","offered":false}]},{"deviceId":"75c8fd50-7fdb-4944-8f53-1725c52a58fa","name":"Old Mac","needsInfinitary":true,"programs":[]},{"deviceId":"3c30dea7-ae53-4787-978c-b0941411adfe","name":"Build Mac","programs":[{"program":"claude-code","name":"Claude Code","version":"2.1.235","newest":"2.1.235","minimum":"2.1.234","offered":false,"step":"updated"}]}]}"""
    }
}
