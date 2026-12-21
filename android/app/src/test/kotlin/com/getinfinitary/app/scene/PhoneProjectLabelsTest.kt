package com.getinfinitary.app.scene

import android.app.Application
import android.graphics.Typeface
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.getinfinitary.app.PhoneAppearance
import com.getinfinitary.app.PhoneScreenFixture
import com.getinfinitary.app.PreferencesSaved
import com.getinfinitary.kit.PhoneContract
import com.getinfinitary.kit.PhoneCrewGrouping
import com.getinfinitary.kit.PhoneProjectLabels
import com.getinfinitary.kit.PhoneRequest
import com.getinfinitary.kit.StandInComputer
import kotlinx.serialization.json.JsonArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The captain's ask on INF-219, "a toggle settings in appearance that allows us to toggle between project icon and
 * project names", on Android (the iPhone's `PhoneProjectLabelsTests` and `PhoneCrewGroupsTests`).
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(application = Application::class, sdk = [35])
class PhoneProjectLabelsTest : PhoneScreenFixture() {
    init { SceneFixtures.install() }

    private val names = listOf("website", "infinitary-fork-long-project-name")
    private val projects = names.map { mapOf("id" to it, "name" to it, "repo" to mapOf("name" to it, "kind" to "git")) }
    private val tasks = names.map { SceneBoards.task("$it-1", it) }

    @Test
    fun aGroupsMarkerIsItsIconOrItsName() {
        val roster = PhoneSceneRoster.Cache().read(SceneBoards.board(1, tasks, projects), emptyList(), "Mac", true, 1, 1, "project", null)
        val tile = PhoneSceneSuns.Tile(0, 0, 0)
        val drawn = PhoneSceneSuns.Cache()
        val wording = PhoneSceneSuns.Names(0, Typeface.DEFAULT)
        fun sizes(words: PhoneSceneSuns.Names?, scale: Double) = drawn
            .read(roster, emptyList(), emptyMap(), tile, light = false, names = words, scale = scale)
            .images.mapValues { PhoneSceneSuns.width(it.value) to PhoneSceneSuns.height(it.value) }
        val short = "project:website"
        val long = "project:infinitary-fork-long-project-name"

        assertEquals(mapOf(short to (30.0 to 30.0), long to (30.0 to 30.0)), sizes(null, 1.0))
        val wide = sizes(wording, 10.0)
        assertTrue("A longer name is wider", wide.getValue(long).first > wide.getValue(short).first)
        assertTrue("A name stops at 150 points", wide.getValue(long).first <= 150.0)
        val (a, b) = PhoneSceneSuns.groups(roster).map { it.x }
        // At this scale the two centers are 100 points apart, which leaves each name 92.
        val narrow = sizes(wording, 100.0 / kotlin.math.abs(a - b))
        assertTrue("A name stops short of its neighbor's", narrow.getValue(long).first <= 92.0)
        assertEquals(30.0 to 30.0, sizes(null, 1.0).getValue(long))
    }

    @Test
    fun namesAreChosenInAppearanceAndKeptOnThePhone() {
        val board = SceneBoards.json(mapOf("seq" to 0, "tasks" to tasks, "projects" to projects, "links" to emptyList<Any>()))
        val computer = StandInComputer(mapOf(PhoneRequest.`board`.raw to board))
        val saved = PreferencesSaved(context)
        // A phone never copies its computer's grouping (FORK.md, "A phone starts on By computer").
        PhoneCrewGrouping.save("project", saved)
        inReach(
            computer, cards = JsonArray(emptyList()), appearance = PhoneAppearance(saved),
            scene = { session -> CrewSceneHost(context, session) }, changes = listOf(PhoneContract.crewGrouping),
        )
        assertEquals(PhoneProjectLabels.Icons, PhoneProjectLabels.saved(saved))
        // One press for each group: the marker takes the place of the name under the ring.
        until { compose.onAllNodesWithTag("crew-computer-project:website").fetchSemanticsNodes().isNotEmpty() }
        compose.onAllNodesWithTag("crew-computer-project:website").assertCountEquals(1)

        compose.onNodeWithTag("settings-button").performClick()
        compose.onNodeWithTag("settings-side-phone").performClick()
        compose.onNodeWithTag("settings-appearance").performClick()
        compose.onNodeWithTag("phone-project-labels-names").performScrollTo().performClick()
        compose.waitForIdle()
        assertEquals(PhoneProjectLabels.Names, PhoneProjectLabels.saved(saved))
        assertEquals(PhoneProjectLabels.Names, PhoneAppearance(PreferencesSaved(context)).projectLabels.value)
        compose.onNodeWithTag("phone-project-labels-names").assertIsDisplayed()
    }
}
