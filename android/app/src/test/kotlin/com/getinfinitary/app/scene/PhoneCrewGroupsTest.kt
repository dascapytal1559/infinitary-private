package com.getinfinitary.app.scene

import com.getinfinitary.kit.PhoneBoard
import com.getinfinitary.kit.bool
import com.getinfinitary.kit.get
import com.getinfinitary.kit.isNull
import com.getinfinitary.kit.list
import com.getinfinitary.kit.numeric
import com.getinfinitary.kit.text
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Port the crew scene's painters and replay the desktop traces from generate-phone-scene.ts. The iPhone's own intent
 * (PhoneCrewGroupsTests): grouping the crew animation (docs/crew-orbits.md, "Grouping the crew") seats each crewmate in
 * the group the desktop's own rule picks (src/renderer/src/character/crew/crewGroups.ts), read for rosters across the
 * captain's answers on the middle ring, no grouping (INF-14053) and an away computer.
 */
class PhoneCrewGroupsTest {
    init { SceneFixtures.install() }

    @Test
    fun thePhonesGroupsMatchTheDesktopsForEachRoster() {
        val readings = SceneFixtures.readings("PhoneCrewGroups")
        val projects = readings["projects"].list.map { project ->
            val organization = project["organization"].takeUnless { it.isNull }
                ?.let { PhoneBoard.Project.Organization(it["id"].text!!, it["name"].text!!) }
            PhoneCrewGroups.Project(project["id"].text!!, project["name"].text!!, project["builtIn"].bool!!, organization)
        }
        for (project in projects) assertEquals(readings["units"][project.id].text, project.unit)
        val rosters = readings["rosters"].list
        assertTrue(rosters.isNotEmpty())
        for (roster in rosters) {
            val name = roster["name"].text!!
            val projectOf = roster["crew"].list.mapNotNull { m -> m["project"].text?.let { m["id"].text!! to it } }.toMap()
            val crew = roster["crew"].list.map { PhoneCrewGroups.Crew(it["id"].text!!, it["computer"].text!!, it["away"].bool!!) }
            val plan = PhoneCrewGroups.plan(roster["grouping"].text!!, projects, { projectOf[it] }, roster["focus"].text, crew)
            val desktop = roster["plan"].takeUnless { it.isNull }
            assertEquals(name, desktop?.get("none")?.bool, plan?.none)
            assertEquals(name, desktop?.get("middle")?.text, plan?.middle)
            assertEquals(name, desktop?.get("groups")?.list?.map { it["id"].text }, plan?.groups?.map { it.id })
            assertEquals(name, desktop?.get("groups")?.list?.map { it["name"].text }, plan?.groups?.map { it.name })
            val groups = roster["groups"].takeUnless { it.isNull }
            if (plan == null || groups == null) {
                assertNull(name, plan); assertNull(name, groups); continue
            }
            for (member in crew) {
                assertEquals("$name, ${member.id}", groups[member.id].text, PhoneCrewGroups.group(plan, projects, { projectOf[it] }, member))
            }
        }
    }

    private fun task(id: String, project: String, parent: String? = null, program: Boolean = false) =
        SceneBoards.task(id, project).apply {
            parent?.let { put("parentId", it) }
            if (program) put("program", true)
        }

    private val piers = listOf(
        mapOf("id" to "north", "name" to "north-pier", "repo" to mapOf("name" to "north-pier", "kind" to "git")),
        mapOf("id" to "south", "name" to "south-pier", "repo" to mapOf("name" to "south-pier", "kind" to "git")),
    )

    /**
     * docs/crew-orbits.md, "Grouping the crew": a program draws once, where its live parts run, as the desktop's
     * routePrograms. The phone's focus moves north-pier's live part from its project's group to the first mate's ring, and
     * its program moves with it instead of keeping a copy in the group it left.
     */
    @Test
    fun aProgramDrawsOnceWhereItsLivePartsRunWhenTheFocusMovesThem() {
        val board = SceneBoards.board(
            1, listOf(task("survey", "north", program = true), task("north-part", "north", parent = "survey"), task("south-crew", "south")), piers,
        )
        val cache = PhoneSceneRoster.Cache()
        fun drawnAt(focus: String?) = cache.read(board, emptyList(), "Mac", true, 1, 1, "project", focus)
            .computers.filter { c -> c.programs.any { it.id == "survey" } }.map { it.id }
        assertEquals("Two projects' crew and no focus: north-pier keeps its own group", listOf("project:north"), drawnAt(null))
        assertEquals("Focused on north-pier, its program sits with the first mate alone", listOf("home"), drawnAt("north"))
        assertEquals("At All projects it goes back to north-pier's group alone", listOf("project:north"), drawnAt(null))
    }

    /**
     * docs/crew-orbits.md, "Grouping the crew", as the desktop lists only the plan's groups: a program between stages
     * keeps the group its parts last ran in, draws nothing while the focus makes that project the middle, and comes back to
     * the group at All projects, never drawn alone in a group the plan does not have.
     */
    @Test
    fun aProgramBetweenStagesDrawsNothingWhileItsGroupLeavesThePlan() {
        val cache = PhoneSceneRoster.Cache()
        val running = SceneBoards.board(
            1,
            listOf(task("survey", "north", program = true), task("north-part", "north", parent = "survey"), task("north-crew", "north"), task("south-crew", "south")),
            piers,
        )
        val between = SceneBoards.board(2, listOf(task("survey", "north", program = true), task("north-crew", "north"), task("south-crew", "south")), piers)
        fun read(board: SceneBoard, revision: Int, focus: String?): Pair<List<String>, List<String>> {
            val roster = cache.read(board, emptyList(), "Mac", true, 1, revision, "project", focus)
            return roster.computers.map { it.id } to roster.computers.filter { c -> c.programs.any { it.id == "survey" } }.map { it.id }
        }
        assertEquals(listOf("project:north"), read(running, 1, null).second)
        assertEquals("Between stages it keeps north-pier's group", listOf("project:north"), read(between, 2, null).second)
        val focused = read(between, 2, "north")
        assertEquals("Focused on north-pier, no group is left for north-pier alone", listOf("home", "project:south"), focused.first)
        assertEquals("Its group left the plan, so the program draws nothing, as on the desktop", emptyList<String>(), focused.second)
        assertEquals("At All projects it is back in north-pier's group", listOf("project:north"), read(between, 2, null).second)
    }

    /** The captain's ask: Scratch workers orbiting in the center sit above other projects' workers and shapes. */
    @Test
    fun scratchCenterOrbitDrawsAboveOtherProjects() {
        val projects = listOf(
            mapOf("id" to "scratch", "name" to "Scratch"),
            mapOf("id" to "north", "name" to "north-pier", "repo" to mapOf("name" to "north-pier", "kind" to "git")),
            mapOf("id" to "south", "name" to "south-pier", "repo" to mapOf("name" to "south-pier", "kind" to "git")),
        )
        val board = SceneBoards.board(
            1,
            listOf(
                task("scratch-1", "scratch"), task("scratch-2", "scratch"),
                task("scratch-3", "scratch"), task("scratch-4", "scratch"),
                task("north-1", "north"), task("north-2", "north"),
                task("north-3", "north"), task("north-4", "north"),
                task("south-1", "south"), task("south-2", "south"),
            ),
            projects,
        )
        val roster = PhoneSceneRoster(board, emptyList(), "Mac", true, 1, grouping = "project", focus = null)
        val frame = PhoneSceneMotion().frame(roster, 0.0, true)
        val firstHome = frame.glyphs.indexOfFirst { it.group == PhoneCrewGroups.HOME }
        val lastOther = frame.glyphs.indexOfLast { it.group != PhoneCrewGroups.HOME }
        assertTrue("Every center (Scratch) glyph sorts after other projects' glyphs", firstHome > lastOther && lastOther >= 0)
        val otherDepths = frame.glyphs.subList(0, firstHome).map { it.depth }
        val homeDepths = frame.glyphs.subList(firstHome, frame.glyphs.size).map { it.depth }
        assertEquals(otherDepths.sorted(), otherDepths)
        assertEquals(homeDepths.sorted(), homeDepths)

        // Painter draw order: other far -> other near -> Scratch far (even at depth 0.1).
        val otherTask = roster.tasks.first { it.id == "north-1" }
        val scratchTask = roster.tasks.first { it.id == "scratch-1" }
        val otherFar = SceneGlyph(otherTask, Pt(60.0, 120.0), Pt(60.0, 120.0)).also { it.group = "project:north"; it.depth = 0.2 }
        val otherNear = SceneGlyph(otherTask, Pt(220.0, 120.0), Pt(220.0, 120.0)).also { it.group = "project:north"; it.depth = 0.8 }
        val scratchFar = SceneGlyph(scratchTask, Pt(380.0, 120.0), Pt(380.0, 120.0)).also { it.group = PhoneCrewGroups.HOME; it.depth = 0.1 }
        val drawFrame = PhoneSceneMotion.Frame(listOf(otherFar, otherNear, scratchFar), emptyList(), emptyList(), emptyList())

        val batch = PenBatch()
        batch.reset(500, 300, 1.0)
        val pen = ScenePen(batch)
        val palette = CharacterPainter.Palette(
            acc = CharacterPainter.RGB(127.0, 220.0, 255.0),
            dim = CharacterPainter.RGB(46.0, 106.0, 140.0),
            hot = CharacterPainter.RGB(255.0, 162.0, 87.0),
            bg = CharacterPainter.RGB(5.0, 7.0, 13.0),
            quiet = CharacterPainter.RGB(148.0, 156.0, 168.0),
            boost = 1.0,
            haloBoost = 1.0,
            accent = PenColor(0.5, 0.86, 1.0, 1.0),
            muted = PenColor(0.6, 0.6, 0.6, 1.0),
        )
        PhoneCrewPainter.draw(drawFrame, 0.0, true, pen, palette)

        val target = batch.target(0)
        val xs = (0 until target.count).map { idx -> target.data[idx * PenBatch.FLOATS] }
        val otherFarLast = xs.indexOfLast { kotlin.math.abs(it - 60f) < 35f }
        val otherNearFirst = xs.indexOfFirst { kotlin.math.abs(it - 220f) < 35f }
        val otherNearLast = xs.indexOfLast { kotlin.math.abs(it - 220f) < 35f }
        val scratchFarFirst = xs.indexOfFirst { kotlin.math.abs(it - 380f) < 35f }
        assertTrue("Other far draws before other near", otherFarLast in 0 until otherNearFirst)
        assertTrue("Other near draws before Scratch far", otherNearLast in 0 until scratchFarFirst)
    }

    /**
     * The captain's ask on INF-161: "when a new project worker is added the other project clusters shift too much position
     * rather than shifting minimum needed to produce space, like workers around a project already do". The board lists
     * projects in the order they were added, so docs, added second, gains its first crewmate after projects added later
     * already have groups; it goes outermost on the right, and every other group keeps its side and its place from home.
     */
    @Test
    fun aProjectJoiningLeavesEveryOtherGroupWhereItWas() {
        val added = listOf("website", "docs", "shop", "studio", "billing")
        val projects = added.map { mapOf("id" to it, "name" to it, "repo" to mapOf("name" to it, "kind" to "git")) }
        val cache = PhoneSceneRoster.Cache()
        fun sides(crew: List<String>, revision: Int): Map<String, Double> =
            cache.read(SceneBoards.board(revision, crew.map { task("$it-1", it) }, projects), emptyList(), "Mac", true, 1, revision, "project", null)
                .sides.mapKeys { it.key.removePrefix(PhoneCrewGroups.PREFIX) }
        val before = sides(listOf("website", "shop", "studio", "billing"), 1)
        assertEquals(listOf("billing", "shop", "studio", "website"), before.keys.sorted())
        val joined = sides(listOf("website", "docs", "shop", "studio", "billing"), 2)
        for ((id, at) in before) assertEquals("$id keeps its side and its place from home", at, joined[id]!!, 0.0)
        assertTrue("Docs goes outermost on the right", joined["docs"]!! > maxOf(before["website"]!!, before["studio"]!!))
        // Shop, nearest home on the left, leaves: billing moves in, and the right holds still.
        val left = sides(listOf("website", "docs", "studio", "billing"), 3)
        for (id in listOf("website", "studio", "docs")) assertEquals("$id holds still", joined[id]!!, left[id]!!, 0.0)
        assertTrue("Billing moves in toward home", left["billing"]!! > joined["billing"]!!)
        assertTrue("Billing stays on the left", left["billing"]!! < 0)
    }

    /**
     * The captain's ask: "the home animations to group projects by their organization". The ring an organization's projects
     * share is the desktop's own (`organizationRing` in src/renderer/src/character/crew/projectSeats.ts).
     */
    @Test
    fun anOrganizationsRingMatchesTheDesktops() {
        val rings = SceneFixtures.readings("PhoneCrewGroups")["rings"].list
        assertTrue(rings.isNotEmpty())
        for (desktop in rings) {
            val radii = desktop["radii"].list.map { it.numeric!! }
            val ring = PhoneCrewGroups.organizationRing(radii, PhoneCrewGroups.ORGANIZATION_GAP)
            assertEquals("$radii", desktop["ring"].numeric!!, ring.ring, 1e-6)
            assertEquals("$radii", desktop["reach"].numeric!!, ring.reach, 1e-6)
            assertEquals("$radii", desktop["below"].numeric!!, ring.below, 1e-6)
            assertEquals("$radii", desktop["at"].list.size, ring.at.size)
            for ((drawn, at) in desktop["at"].list.zip(ring.at)) {
                assertEquals("$radii", drawn["x"].numeric!!, at.x, 1e-6); assertEquals("$radii", drawn["y"].numeric!!, at.y, 1e-6)
            }
        }
    }

    /**
     * The captain's ask: "the home animations to group projects by their organization", with the approved plan's one place
     * for a group's projects and its rule that a project joining leaves the ones already there where they were. Two of an
     * organization's projects stand round one center, apart from each other; a third joins them without moving another
     * project's group to its other side; one left alone has no name.
     */
    @Test
    fun anOrganizationsProjectsShareOnePlace() {
        val acme = mapOf("id" to "github.com/acme-labs", "name" to "Acme Labs")
        val projects = listOf("website", "billing", "shop", "support", "studio").map { id ->
            mapOf("id" to id, "name" to id, "repo" to mapOf("name" to id, "kind" to "git")) +
                if (id in listOf("billing", "support", "studio")) mapOf("organization" to acme) else emptyMap()
        }
        val cache = PhoneSceneRoster.Cache()
        fun read(crew: List<String>, revision: Int) =
            cache.read(SceneBoards.board(revision, crew.map { task("$it-1", it) }, projects), emptyList(), "Mac", true, 1, revision, "project", null)
        assertTrue("One project alone is not a group", read(listOf("website", "billing", "shop"), 1).organizations.isEmpty())
        val two = read(listOf("website", "billing", "shop", "support"), 2)
        val group = two.organizations.single()
        assertEquals("Acme Labs", group.name)
        assertEquals(listOf("project:billing", "project:support"), group.members)
        val pair = two.computers.filter { it.id in group.members }.map(two::center)
        assertEquals(group.x, pair[0].x, 1e-6); assertEquals(group.x, pair[1].x, 1e-6)
        assertTrue("The first project stands at the ring's top", pair[0].y < two.height / 2)
        assertTrue(pair[1].y > two.height / 2)
        assertEquals("Four busy projects take three places", 3, two.sides.size)

        val sides = two.sides
        val three = read(listOf("website", "billing", "shop", "support", "studio"), 3)
        assertEquals(listOf("project:billing", "project:support", "project:studio"), three.organizations.single().members)
        for ((id, at) in sides) assertTrue("$id keeps its side", three.sides[id]!! * at > 0)
    }
}
