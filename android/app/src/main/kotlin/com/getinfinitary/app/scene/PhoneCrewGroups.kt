package com.getinfinitary.app.scene

import com.getinfinitary.kit.PhoneBoard
import com.getinfinitary.kit.PhoneComputerPresence
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

/**
 * Grouping the crew animation (docs/crew-orbits.md, "Grouping the crew"), by project or not at all as this phone's
 * Appearance chooses (`PhoneAppearance`): a port of the desktop's src/renderer/src/character/crew/crewGroups.ts
 * (`groupPlanOf`, `groupOf`, `unitOf`) and projectSeats.ts (`organizationRing`), replayed against that rule's own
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

    /**
     * The small ring an organization's crews share, the first at the top: how far each center stands from the middle,
     * how far the whole reaches, how far straight down it does, and each center.
     */
    data class Ring(val ring: Double, val reach: Double, val below: Double, val at: List<Pt>)

    /** The smallest ring on which no two crews come closer than `gap`; one crew alone sits in the middle. */
    fun organizationRing(radii: List<Double>, gap: Double): Ring {
        val n = radii.size
        var ring = 0.0
        for (i in 0 until n) for (j in i + 1 until n) {
            ring = max(ring, (radii[i] + radii[j] + gap) / (2 * sin(PI * min(j - i, n - j + i) / n)))
        }
        val at = (0 until n).map { i ->
            val angle = (i.toDouble() / n * 2 - 0.5) * PI
            Pt(ring * cos(angle), ring * sin(angle))
        }
        val below = at.withIndex().maxOfOrNull { (i, point) -> point.y + radii[i] } ?: 0.0
        return Ring(ring, ring + (radii.maxOrNull() ?: 0.0), max(ring, below), at)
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
