package com.getinfinitary.kit

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * What the crew scene draws from the computer's own look, for [PhoneSession], which builds one and is its only caller:
 * its crew grouping and its crew spotlight, each read at every reach and taken from every look push. Used on the
 * session's one thread.
 */
internal class PhoneSessionLook(
    private val scope: CoroutineScope,
    private val inReach: () -> Boolean,
    private val read: suspend (String, List<JsonElement>) -> JsonElement,
) {
    private val _crewGrouping = MutableStateFlow<String?>(null)
    /**
     * How the computer's own crew animation groups the crew (`crew-grouping`, docs/android.md, "Grouping the crew"), as
     * heard at each reach or in a look push; null until heard. A phone that has not chosen its own starts from it, once
     * (`PhoneCrewGrouping`); this phone's choice is never sent to the computer.
     */
    val crewGrouping: StateFlow<String?> = _crewGrouping.asStateFlow()
    private val _homeGroupsCrew = MutableStateFlow(false)
    /** The computer answers its grouping, so the phone's Appearance offers its own choice. */
    val homeGroupsCrew: StateFlow<Boolean> = _homeGroupsCrew.asStateFlow()
    private val _crewSpotlight = MutableStateFlow("everyone")
    /**
     * Which crew the computer's look keeps in full light (`crew-spotlight`, docs/android.md, "Spotlight"): everyone,
     * working or needs-you, as heard at each reach or in a look push. The phone has no choice of its own, so a computer
     * that does not list the change lights everyone.
     */
    val crewSpotlight: StateFlow<String> = _crewSpotlight.asStateFlow()
    private var homeSpotlightsCrew = false

    /** The welcome's changes: a computer without a change never names its value, so the phone draws the default. */
    fun welcomed(changes: Collection<String>) {
        _homeGroupsCrew.value = PhoneContract.crewGrouping in changes
        if (!_homeGroupsCrew.value) _crewGrouping.value = null
        homeSpotlightsCrew = PhoneContract.crewSpotlight in changes
        if (!homeSpotlightsCrew) _crewSpotlight.value = "everyone"
    }

    /**
     * The look, pushed whole whenever a screen changes it. A computer that lists grouping always names its absence, and
     * one that lists the spotlight leaves it out only for everyone.
     */
    fun pushed(look: JsonObject) {
        if (_homeGroupsCrew.value) _crewGrouping.value = look["crewGrouping"].text ?: "computer"
        if (homeSpotlightsCrew) _crewSpotlight.value = look["crewSpotlight"].text ?: "everyone"
    }

    /**
     * Reads both at each reach; a look push carries each later change. This phone keeps only the first grouping it hears,
     * while it has no choice of its own (`PhoneCrewGrouping.seed`).
     */
    fun reached() {
        if (!inReach()) return
        if (_homeGroupsCrew.value) scope.launch {
            val value = runCatching { read(PhoneRequest.`crewGrouping`.raw, emptyList()) }.getOrNull() ?: return@launch
            if (_homeGroupsCrew.value) value["grouping"].text?.let { _crewGrouping.value = it }
        }
        if (homeSpotlightsCrew) scope.launch {
            val args = listOf(JsonArray(listOf(JsonPrimitive(PhoneContract.crewSpotlight))))
            val value = runCatching { read(PhoneRequest.`settingsCurrent`.raw, args) }.getOrNull() ?: return@launch
            if (homeSpotlightsCrew) _crewSpotlight.value = value[PhoneContract.crewSpotlight]["spotlight"].text ?: "everyone"
        }
    }
}
