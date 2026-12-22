package com.getinfinitary.kit

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive

/**
 * Where Settings' Knowledge page is (docs/android.md, "Knowledge in Settings"), the knowledge parts of the iPhone kit's
 * `PhoneSettingsCard`: the place the Knowledge panel's browser card last kept, every ask a Knowledge link made and the
 * item the last one named. The app keeps one per computer, so closing Settings and opening it again, or a window made
 * again, finds the browser where it was. Used on one thread, as the session is.
 */
class PhoneKnowledgePlace {
    /**
     * Where the browser was, as it last kept it (`card.keep`), starting where the computer's Settings → Knowledge opens
     * (`KEPT` in src/renderer/src/settings/KnowledgeTab.tsx).
     */
    var kept: JsonElement = PhoneJson.obj("tab" to JsonPrimitive("directions"), "scope" to JsonPrimitive("all"))
        private set
    /**
     * Every ask a Knowledge link made while the app runs: the browser answers an ask only past the revision its kept
     * place last answered, so a page born again starts at this count, never at 1.
     */
    var asks = 0
        private set
    /** The rule, tab or entry the last Knowledge link named (`d:<id>`, `tab:<tab>`, `entry:<id>[@revision]`). */
    var item: String? = null
        private set

    /** A Knowledge link opened Settings at Knowledge, naming `item` or nothing. */
    fun ask(item: String?) {
        asks += 1
        this.item = item
    }

    fun keep(kept: JsonElement) { this.kept = kept }

    /**
     * Whether the page shows one rule or entry in place of its list, with a Back of its own (`detail` in
     * src/panels/knowledge/place.ts, set only where the page is too narrow for both).
     */
    val open: Boolean get() = kept["detail"] == JsonPrimitive(true)

    /**
     * The Knowledge panel's browser card as the Knowledge page draws it, inside Settings and never on Home of its own:
     * the last link's item as its data, the asks counted so far as its revision and the place it last kept. Null while
     * the panel declares no browser card.
     */
    fun page(panel: PhonePanel, title: String): PhonePanelCardEntry? {
        val declared = panel.cards[VIEW]?.takeIf { it.view in panel.cardViews } ?: return null
        return PhonePanelCardEntry(
            panel = panel.id, id = "settings", view = declared.view, title = title,
            width = declared.width ?: PhonePanelWords.defaultCardWidth, height = "fill",
            data = item?.let { PhoneJson.obj("item" to JsonPrimitive(it)) } ?: JsonNull,
            revision = asks, kept = kept,
        )
    }

    companion object {
        /** The Knowledge panel's card its manifest declares, the browser (src/panels/knowledge/manifest.json). */
        const val VIEW = "browser"
    }
}
