package com.getinfinitary.kit

import kotlinx.serialization.json.JsonNull
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * INF-190's approved plan, Android's part INF-195, as the iPhone kit's PhoneSettingsCardTests hold it for the iPhone: a
 * Knowledge link opens Settings' Knowledge page with its item, each link counts as an ask past the revision the
 * browser's kept place last answered, and that place outlives closing Settings.
 */
class PhoneKnowledgePlaceTest {
    /**
     * The Knowledge panel as the computer lists it among the app's own panels, with the browser card its manifest
     * declares (src/panels/knowledge/manifest.json).
     */
    private fun knowledge(cardViews: List<String> = listOf("browser")): PhonePanel = PhonePanelList.decode(json(mapOf("extensions" to listOf(mapOf(
        "id" to "knowledge", "source" to "app", "by" to null, "title" to "Knowledge",
        "placement" to mapOf("x" to "right", "y" to "bottom"), "order" to 20, "size" to "content", "present" to true, "ownPresence" to true,
        "moves" to false, "running" to false, "reads" to listOf("knowledge.directions"), "sql" to emptyList<String>(), "panel" to null,
        "frame" to mapOf("version" to "89abcdef01234567"), "cardViews" to cardViews,
        "cards" to mapOf("browser" to mapOf("view" to "browser", "title" to "Knowledge", "width" to "wide", "height" to "fill")),
        "header" to listOf(mapOf("id" to "open", "icon" to "open", "label" to "Open Knowledge")),
        "commands" to emptyList<Any>(), "server" to null, "error" to null,
    ))))).single()

    @Test fun knowledgeLinksOpenTheBrowserWithTheItemAndItsKeptPlace() {
        val panel = knowledge()
        val place = PhoneKnowledgePlace()
        place.ask("d:friday-merges")
        val first = place.page(panel, "Wissen")!!
        assertEquals(listOf("knowledge", "settings", "browser", "Wissen", "wide", "fill"),
            listOf(first.panel, first.id, first.view, first.title, first.width, first.height))
        assertEquals(json(mapOf("item" to "d:friday-merges")), first.data)
        assertEquals(1, first.revision)
        assertEquals(json(mapOf("tab" to "directions", "scope" to "all")), first.kept)
        assertFalse(place.open)

        val moved = json(mapOf("tab" to "directions", "answered" to 1, "detail" to true))
        place.keep(moved)
        assertTrue("A rule open in place of the list has a Back of its own", place.open)
        place.ask(null)
        val again = place.page(panel, "Wissen")!!
        assertEquals(2, again.revision)
        assertEquals(moved, again.kept)
        assertEquals(JsonNull, again.data)

        // Settings opened again by its own button asks the browser nothing new.
        assertEquals(2, place.page(panel, "Wissen")?.revision)
        assertNull("A panel that declares no browser card", place.page(knowledge(cardViews = emptyList()), "Wissen"))
    }
}
