package com.getinfinitary.app.scene

import android.app.Application
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Typeface
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.assertTextEquals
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
import java.io.ByteArrayOutputStream
import kotlinx.serialization.json.JsonArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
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

    /**
     * The captain's ask: letter icons "just smaller text to accommodate the same size icon", with "slight padding on the
     * letter icons. Maybe just four pixels on each side." Every tile is the picture's own square, and no letter reaches
     * the 4 points inside its 1-point border, held to a quarter of a point (one pixel).
     */
    @Test
    fun lettersKeepClearOfTheirSquareTilesEdges() {
        val tile = PhoneSceneSuns.Tile(Color.BLACK, Color.GRAY, Color.WHITE)
        val blank = PhoneSceneSuns.picture(" ", null, tile)
        for (letters in listOf("B", "AL", "WW", "SHO", "WWW", "WOLF", "WWWW")) {
            val drawn = PhoneSceneSuns.picture(letters, null, tile)
            assertEquals(letters, 30.0 to 30.0, PhoneSceneSuns.width(drawn) to PhoneSceneSuns.height(drawn))
            val inked = (0 until drawn.width).filter { x -> (0 until drawn.height).any { y -> drawn.getPixel(x, y) != blank.getPixel(x, y) } }
            assertTrue("$letters keeps the start clear", inked.first() >= 19)
            assertTrue("$letters keeps the end clear", inked.last() <= 100)
        }
    }

    /**
     * The captain's ask: "Can we get project groups an icon as well?", with letters while it has none. The group's icon
     * stands in for its letters once it is read, its letters follow its name, and Names draws neither.
     */
    @Test
    fun aGroupWearsItsIconOrItsLetters() {
        val tile = PhoneSceneSuns.Tile(Color.BLACK, Color.GRAY, Color.WHITE)
        val png = ByteArrayOutputStream().also {
            Bitmap.createBitmap(8, 8, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.GREEN) }.compress(Bitmap.CompressFormat.PNG, 100, it)
        }.toByteArray()
        fun mark(name: String, icon: String? = null, words: PhoneSceneSuns.Names? = null): Bitmap? {
            val group = mapOf("id" to "github.com/acme-labs", "name" to name) + listOfNotNull(icon?.let { "icon" to it })
            val board = SceneBoards.board(1, tasks, projects.map { it + ("organization" to group) })
            val roster = PhoneSceneRoster.Cache().read(board, emptyList(), "Mac", true, 1, 1, "project", null)
            return PhoneSceneSuns.Cache().read(roster, board.projects, mapOf("logo" to png), tile, light = false, names = words)
                .organizations["organization:github.com/acme-labs"]
        }
        fun letters(words: String) = PhoneSceneSuns.picture(words, null, tile)
        assertTrue(letters("AL").sameAs(mark("Acme Labs")))
        assertTrue("A renamed group's letters follow its name", letters("BA").sameAs(mark("Billing and support")))
        assertTrue("Letters stand in until the icon is read", letters("AL").sameAs(mark("Acme Labs", icon = "unread")))
        assertTrue(PhoneSceneSuns.picture("AL", png, tile).sameAs(mark("Acme Labs", icon = "logo")))
        assertNull("Names draws the name", mark("Acme Labs", icon = "logo", words = PhoneSceneSuns.Names(0, Typeface.DEFAULT)))
    }

    @Test
    fun namesAreChosenInAppearanceAndKeptOnThePhone() {
        val board = SceneBoards.json(mapOf("seq" to 0, "tasks" to tasks, "projects" to projects, "links" to emptyList<Any>()))
        val computer = StandInComputer(mapOf(PhoneRequest.`board`.raw to board))
        val saved = PreferencesSaved(context)
        // The stand-in computer answers no grouping, so By project has to be this phone's own choice.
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
        // INF-664: Project labels is the fork's own, so it wears the computer's Fork mark after its name.
        compose.onNodeWithTag("phone-project-labels-fork").assertTextEquals("Fork")
        picture("settings-project-labels")
        assertEquals(PhoneProjectLabels.Names, PhoneProjectLabels.saved(saved))
        assertEquals(PhoneProjectLabels.Names, PhoneAppearance(PreferencesSaved(context)).projectLabels.value)
        compose.onNodeWithTag("phone-project-labels-names").assertIsDisplayed()
    }
}
