package com.getinfinitary.app.scene

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * While a crewmate's summary is open, or crew browsing selects one, the scene lights that crewmate's project on every
 * computer and every other crewmate keeps a quarter of its light, as the desktop's project focus does. Nothing moves for
 * it. A port of the desktop's src/renderer/src/character/crew/focusLight.ts (`restedLight`, `lightTarget`,
 * `inSpotlight`, `lightFrame`); the quarter is the desktop's own value, carried in the scene data.
 *
 * The home's look spotlight (docs/android.md, "Spotlight") drops every crewmate outside it to the same quarter, whatever
 * the focus, so the phone draws the computer's choice rather than one of its own; a crewmate it keeps follows the focus
 * as before. Suns and organization marks stand for projects, not crew, so the spotlight leaves them to the focus.
 */
object PhoneFocusLight {
    val outOfFocus get() = CharacterCatalog.shared.focus["outOfFocusLight"]!!

    /**
     * One crewmate the light reads: its task id, its project, if known, and whether the spotlight keeps it lit. A sun or
     * mark is always kept, since the spotlight picks crew only.
     */
    data class Member(val id: String, val project: String?, val kept: Boolean = true)

    /** The project in light: the project of the crewmate rested on when the board names one, else `held` (null lights everyone). */
    fun project(held: String?, rested: String?): String? = if (rested.isNullOrEmpty()) held else rested

    /** The light a crewmate is headed for: full in the lit project, with no project lit, or with no project known. */
    fun target(lit: String?, project: String?): Double {
        if (lit == null || project.isNullOrEmpty()) return 1.0
        return if (project == lit) 1.0 else outOfFocus
    }

    /**
     * Whether the look's spotlight keeps a crewmate lit: one at work for `working`, and for `needs-you` one wearing the
     * waiting-on-you beacon (the Tasks panel's Waiting on you), so it eases out with the beacon once the wait ends. Any
     * other value, a later choice this phone does not know included, lights everyone rather than dimming crew for a
     * reason it cannot name.
     */
    fun inSpotlight(spotlight: String?, working: Boolean, waiting: Boolean): Boolean = when (spotlight) {
        "working" -> working
        "needs-you" -> waiting
        else -> true
    }

    /**
     * Each crewmate's light by task id, moved toward its target by `elapsed` of a `duration` move (seconds; zero is a cut,
     * as under reduced motion). A crewmate gone from `crew` lets its light go. Returns whether any light still moves.
     */
    fun step(crew: List<Member>, lit: String?, state: MutableMap<String, Double>, elapsed: Double, duration: Double): Boolean {
        val span = 1 - outOfFocus
        val move = if (duration <= 0) 1.0 else min(1.0, max(0.0, elapsed) / duration)
        val present = HashSet<String>(); var moving = false
        for (member in crew) {
            if (!present.add(member.id)) continue
            val target = if (member.kept) target(lit, member.project) else outOfFocus
            val was = state[member.id] ?: target
            val light = if (abs(target - was) <= move * span) target else was + (if (target > was) 1 else -1) * move * span
            state[member.id] = light
            if (light != target) moving = true
        }
        state.keys.retainAll(present)
        return moving
    }

    /**
     * Each sun's glow by its group id, moved toward full while its project is lit and toward none otherwise by `elapsed`
     * of a `duration` move, as the desktop's `lightFrame` eases a sun's glow: no sun glows at rest. Returns whether any
     * glow still moves.
     */
    fun glow(suns: List<Pair<String, Boolean>>, state: MutableMap<String, Double>, elapsed: Double, duration: Double): Boolean {
        val move = if (duration <= 0) 1.0 else min(1.0, max(0.0, elapsed) / duration)
        val present = HashSet<String>(); var moving = false
        for ((id, lit) in suns) {
            if (!present.add(id)) continue
            val target = if (lit) 1.0 else 0.0
            val was = state[id] ?: target
            val glow = if (abs(target - was) <= move) target else was + (if (target > was) 1 else -1) * move
            state[id] = glow
            if (glow != target) moving = true
        }
        state.keys.retainAll(present)
        return moving
    }
}
