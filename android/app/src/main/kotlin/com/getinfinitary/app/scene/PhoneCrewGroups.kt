package com.getinfinitary.app.scene

import com.getinfinitary.kit.PhoneBoard
import com.getinfinitary.kit.PhoneComputerPresence
import kotlin.math.PI
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

/**
 * Grouping the crew animation (docs/crew-orbits.md, "Grouping the crew"), by project or not at all as this phone's
 * Appearance chooses (`PhoneAppearance`): a port of the desktop's src/renderer/src/character/crew/crewGroups.ts
 * (`groupPlanOf`, `groupOf`, `unitOf`) and projectSeats.ts (`onRing`, `organizationRing`), replayed against that rule's own
 * readings in PhoneCrewGroupsTest.
 *
 * - A crewmate whose computer is away (out of reach, or not known to be in reach) stays in that computer's frozen group,
 *   whatever the grouping.
 * - With no grouping, every other crewmate sits with the first mate.
 * - By project, the built-in projects, Scratch and the app's own workspace, always sit with the first mate.
 * - So does the middle project: the only project of the person's own with crew, else the phone's project focus, else none.
 * - Every other crewmate sits in its project's group.
 * - A crewmate whose project the board does not name yet keeps its computer's group.
 */
object PhoneCrewGroups {
    const val HOME = "home"

    /** A project group's id is this, then the project's id: never a computer's id. */
    const val PREFIX = "project:"

    /** An organization's place is this, then its id: never a computer's or a project group's. */
    const val ORGANIZATION_PREFIX = "organization:"

    /** Between two crews in an organization's ring, in desktop scene pixels (the desktop's `ORGANIZATION_GAP_PX`). */
    const val ORGANIZATION_GAP = 26.0

    /** Between the widest crew on that ring and its middle, where the organization's icon stands (`ORGANIZATION_MIDDLE_PX`). */
    const val ORGANIZATION_MIDDLE = 28.0

    data class Project(val id: String, val name: String, val builtIn: Boolean, val organization: PhoneBoard.Project.Organization? = null) {
        /** The place its group takes: its own, or the one every project of its organization shares. */
        val unit get() = organization?.let { ORGANIZATION_PREFIX + it.id } ?: (PREFIX + id)
    }
    data class Crew(val id: String, val computer: String, val away: Boolean)
    data class Group(
        val id: String, val name: String, val unit: String,
        /** Its organization's name; null for a project with none. */
        val organization: String? = null,
    )

    data class OnRing(val point: Pt, val near: Double)

    /**
     * A point on a ring that lies on the crew's own first orbital plane (the desktop's `onRing`): how far from the ring's
     * middle it is drawn, and how near the viewer it is, 0 the far end and 1 the near one.
     */
    fun onRing(angle: Double, radius: Double) =
        OnRing(PhoneSceneRoster.projected(SceneOrbit(plane = 0.0, angle = angle, radius = radius)).point, (1 + sin(angle)) / 2)

    /** How far a project group's ring has turned after `seconds` of travel, radians (the desktop's `ringTurn.group`). */
    fun turn(seconds: Double) = seconds * CharacterCatalog.shared.ring["groupDegS"]!! * PI / 180

    /**
     * The ring an organization's crews share, on the crew's own tilted plane: how far each center stands from the middle
     * along the plane, how far the whole reaches along it, how far straight down the screen it does over a whole turn, and
     * each crew's angle.
     */
    data class Ring(val ring: Double, val reach: Double, val below: Double, val angles: List<Double>)

    /**
     * The smallest ring on which no two neighbours come closer than `ORGANIZATION_GAP` and none covers the middle (the
     * desktop's `organizationRing`): the first at the top, the others after it in order, the room to spare shared evenly.
     * One crew alone sits in the middle. `scale` is the scene's share of the desktop's size.
     */
    fun organizationRing(radii: List<Double>, scale: Double): Ring {
        val widest = radii.maxOrNull() ?: 0.0
        val (ring, angles) = if (radii.size < 2) 0.0 to radii.map { 0.0 }
        else packed(radii, ORGANIZATION_GAP * scale, widest + ORGANIZATION_MIDDLE * scale)
        val plane = CharacterCatalog.shared.planes[0]; val flat = cos(plane.inclination * PI / 180)
        return Ring(ring, ring + widest, (ring + widest) * hypot(sin(plane.node), flat * cos(plane.node)), angles)
    }

    private fun packed(radii: List<Double>, gap: Double, clear: Double): Pair<Double, List<Double>> {
        val apart = radii.indices.map { radii[it] + radii[(it + 1) % radii.size] + gap }
        fun steps(ring: Double) = apart.map { 2 * asin(min(1.0, it / (2 * ring))) }
        var small = max(clear, apart.max() / 2); var ring = small
        if (steps(small).sum() > 2 * PI) {
            // A chord is at least 2/pi of its arc, so the neighbours always fit a ring this size.
            ring = max(small, apart.sum() / 4)
            repeat(50) {
                val middle = (small + ring) / 2
                if (steps(middle).sum() > 2 * PI) small = middle else ring = middle
            }
        }
        val taken = steps(ring); val spare = (2 * PI - taken.sum()) / radii.size
        return ring to taken.runningFold(-PI / 2) { angle, step -> angle + step + spare }.dropLast(1)
    }

    /**
     * How far under its ring's middle an organization's name or icon `width` screen points wide stands (the desktop's
     * `organizationNameDrop`): nothing while its corners, with their clear air, lie inside the tilted ring. Both are 30
     * points tall at most.
     */
    fun nameDrop(ring: Double, below: Double, width: Double, scale: Double): Double {
        val plane = CharacterCatalog.shared.planes[0]; val flat = cos(plane.inclination * PI / 180); val x = width / 2 + 14
        val corner = listOf(15.0, -15.0).maxOf { y ->
            hypot(x * cos(plane.node) + y * sin(plane.node), (y * cos(plane.node) - x * sin(plane.node)) / flat)
        }
        return if (ring * scale >= corner) 0.0 else below * scale + 36
    }

    data class Plan(
        /** The project that orbits the first mate at full size, or none. */
        val middle: String?,
        /** The project groups that hold crew, in the board's order. */
        val groups: List<Group>,
        /** Every crewmate in reach sits with the first mate (`none`), or each by its project. */
        val none: Boolean = false,
    )

    /** Scratch (no repository) or the app's own workspace (a `personal` repository), as the desktop's `builtInProject`. */
    fun builtIn(project: SceneBoard.Project): Boolean = !project.repo || project.repoKind == "personal"

    /**
     * The plan for this roster, or null for grouping by computer: the choice is by computer, or by project while the
     * board names no projects. No grouping needs no board.
     */
    fun plan(grouping: String, projects: List<Project>, projectOf: (String) -> String?, focus: String?, crew: List<Crew>): Plan? {
        if (grouping == "none") return Plan(null, emptyList(), none = true)
        if (grouping != "project" || projects.isEmpty()) return null
        val byId = LinkedHashMap<String, Project>(); for (p in projects) byId.putIfAbsent(p.id, p)
        val own = HashSet<String>()
        for (member in crew) if (!member.away) {
            val project = byId[projectOf(member.id) ?: ""]
            if (project != null && !project.builtIn) own += project.id
        }
        val focused = focus?.let { byId[it] }
        val middle = if (own.size == 1) own.first() else focused?.let { if (it.builtIn) null else it.id }
        return Plan(middle, projects.filter { it.id in own && it.id != middle }
            .map { Group(PREFIX + it.id, it.name, it.unit, it.organization?.name) })
    }

    /** The group a crewmate sits in under `plan`; by project, a project the board does not name keeps its computer. */
    fun group(plan: Plan, projects: List<Project>, projectOf: (String) -> String?, member: Crew): String {
        if (member.away) return member.computer
        if (plan.none) return HOME
        val project = projects.firstOrNull { it.id == projectOf(member.id) } ?: return member.computer
        return if (project.builtIn || project.id == plan.middle) HOME else PREFIX + project.id
    }

    /** Each active crewmate's group on this board, by task id, and the plan; null groups everyone by computer. */
    fun read(
        board: SceneBoard?, tasks: List<SceneTask>, presence: List<PhoneComputerPresence>, grouping: String, focus: String? = null,
    ): Pair<Plan, Map<String, String>>? {
        if (board == null) return null
        val projects = board.projects.map { Project(it.id, it.name, builtIn(it), it.organization) }
        val projectOf = HashMap<String, String>(); for (task in tasks) projectOf.putIfAbsent(task.id, task.projectId)
        val crew = tasks.map { task ->
            val computer = PhoneSceneRoster.computerID(task)
            Crew(task.id, computer, computer != HOME && presence.firstOrNull { it.id == computer }?.inReach != true)
        }
        val plan = plan(grouping, projects, { projectOf[it] }, focus, crew) ?: return null
        val groups = LinkedHashMap<String, String>()
        for (member in crew) groups.putIfAbsent(member.id, group(plan, projects, { projectOf[it] }, member))
        return plan to groups
    }
}
