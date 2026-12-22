package com.getinfinitary.app.scene

import com.getinfinitary.kit.flag
import com.getinfinitary.kit.get
import com.getinfinitary.kit.numeric
import com.getinfinitary.kit.text
import com.getinfinitary.kit.list
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Test

/**
 * Replay the desktop traces from generate-phone-scene.ts. While a crewmate's summary is open the phone's scene lights
 * that crewmate's project on every computer with the desktop's own light, and the home's look spotlight (the Home
 * orbits panel the captain approved, INF-571) keeps only working crew, or only crew waiting on the captain, in full
 * light. The readings are the desktop's focusLight.ts for one board of two computers and two projects, as summaries
 * open, move and close under each spotlight. Kun's design pass on the fork's features, row 46, which the captain
 * answered yes, drops a sun's resting glow: each step also holds each project's sun's glow, which shows only while it is
 * lit.
 */
class PhoneFocusLightTest {
    @Test
    fun thePhonesLightMatchesTheDesktopsForOneBoard() {
        val readings = SceneFixtures.readings("PhoneFocusLight")
        val projects = readings["projects"] as JsonObject
        val facts = readings["crew"] as JsonObject
        val steps = readings["steps"].list
        val duration = readings["durationMs"].numeric!! / 1000
        val state = HashMap<String, Double>()
        val suns = (steps[0]["glow"] as JsonObject).keys.sorted()
        val glows = HashMap<String, Double>()
        for ((index, step) in steps.withIndex()) {
            val spotlight = step["spotlight"].text
            val crew = facts.keys.sorted().map {
                val kept = PhoneFocusLight.inSpotlight(spotlight, working = facts[it]["working"].flag, waiting = facts[it]["waiting"].flag)
                PhoneFocusLight.Member(it, projects[it].text, kept)
            }
            val lit = PhoneFocusLight.project(step["held"].text, step["rested"].text?.let { projects[it].text })
            PhoneFocusLight.step(crew, lit, state, step["elapsedMs"].numeric!! / 1000, duration)
            val light = step["light"] as JsonObject
            assertEquals("step $index lights every crewmate", facts.keys, light.keys)
            for ((id, value) in light) {
                assertNotNull("step $index, $id", state[id])
                assertEquals("step $index ($spotlight), $id", value.numeric!!, state[id]!!, 0.000001)
            }
            PhoneFocusLight.glow(suns.map { it to (it == lit) }, glows, step["elapsedMs"].numeric!! / 1000, duration)
            for ((id, value) in step["glow"] as JsonObject) {
                assertNotNull("step $index, the sun of $id", glows[id])
                assertEquals("step $index, the sun of $id", value.numeric!!, glows[id]!!, 0.000001)
            }
        }
    }
}
