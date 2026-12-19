package com.getinfinitary.app

import android.content.Context
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import com.getinfinitary.kit.PhoneLook as LookChoice
import com.getinfinitary.kit.PhoneCrewGrouping
import com.getinfinitary.kit.PhoneOwnTheme
import com.getinfinitary.kit.PhoneOwnThemes
import com.getinfinitary.kit.PhoneProjectLabels
import com.getinfinitary.kit.PhoneSaved
import com.getinfinitary.kit.PhoneSwipeToDecide
import com.getinfinitary.kit.PhoneThemePicks
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** This phone's own Group crew animation (`PhoneAppearance.crewGrouping`) for the crew stage; null while it has none. */
val LocalCrewGrouping = staticCompositionLocalOf<String?> { null }

/** The app's own preferences file, where the phone keeps what it never sends to the computer. */
class PreferencesSaved(context: Context) : PhoneSaved {
    private val preferences = context.getSharedPreferences("phone", Context.MODE_PRIVATE)
    override fun read(key: String): String? = preferences.getString(key, null)
    override fun write(key: String, value: String?) { preferences.edit().apply { if (value == null) remove(key) else putString(key, value) }.apply() }
}

/**
 * The one owner of this phone's look, as the iPhone's `PhoneAppearance`: the choice is saved at once, so it survives a
 * relaunch and an update, and never reaches the computer. It also keeps each kept computer's own themes by its pin.
 */
class PhoneAppearance(private val saved: PhoneSaved) {
    private val _look = MutableStateFlow(LookChoice.saved(saved))
    /** The choice: one theme, or Device, which wears [picks] by Android's own mode. */
    val look: StateFlow<LookChoice> = _look.asStateFlow()
    private var kept: PhoneThemePicks? = PhoneThemePicks.saved(saved)
    private val _picks = MutableStateFlow(kept ?: PhoneThemePicks.Plain)
    /** Device's picks, plain Light and Dark until any are kept; they stay while another theme is chosen. */
    val picks: StateFlow<PhoneThemePicks> = _picks.asStateFlow()
    private var lists: Map<String, List<PhoneOwnTheme>> = PhoneOwnThemes.saved(saved)
    private var heardFrom: String? = null
    private val _ownThemes = MutableStateFlow(PhoneOwnThemes.together(lists))
    /** Every kept computer's own themes together, as Yours lists them. */
    val ownThemes: StateFlow<List<PhoneOwnTheme>> = _ownThemes.asStateFlow()

    private val _projectLabels = MutableStateFlow(PhoneProjectLabels.saved(saved))
    /** Project labels, icons by default: what marks a project's group on Home. */
    val projectLabels: StateFlow<PhoneProjectLabels> = _projectLabels.asStateFlow()

    fun label(labels: PhoneProjectLabels) {
        _projectLabels.value = labels
        labels.save(saved)
    }

    private val _swipeToDecide = MutableStateFlow(PhoneSwipeToDecide.saved(saved))
    /** Swipe to decide (docs/android.md, "Swipe to decide"): off until turned on, kept on this phone alone. */
    val swipeToDecide: StateFlow<Boolean> = _swipeToDecide.asStateFlow()

    fun swipeToDecide(on: Boolean) {
        _swipeToDecide.value = on
        PhoneSwipeToDecide.save(on, saved)
    }

    private val _crewGrouping = MutableStateFlow(PhoneCrewGrouping.saved(saved))
    /**
     * Group crew animation (docs/android.md, "Grouping the crew"), kept on this phone alone; null until this phone
     * chooses or first hears the computer's own choice.
     */
    val crewGrouping: StateFlow<String?> = _crewGrouping.asStateFlow()

    fun crewGrouping(grouping: String) {
        if (grouping !in PhoneCrewGrouping.choices) return
        _crewGrouping.value = grouping
        PhoneCrewGrouping.save(grouping, saved)
    }

    /** A computer's own crew grouping was heard: a phone that has not chosen starts from it, once, and keeps it. */
    fun heardCrewGrouping(grouping: String?) {
        if (_crewGrouping.value == null) PhoneCrewGrouping.seed(grouping, saved)?.let { _crewGrouping.value = it }
    }

    private fun wear(look: LookChoice) {
        _look.value = look
        look.save(saved)
    }

    private fun keepPicks(picks: PhoneThemePicks) {
        kept = picks
        _picks.value = picks
        picks.save(saved)
    }

    /** Whether Device is chosen, which Settings shows as the System Light/Dark switch turned on. */
    val following: Boolean get() = _look.value == LookChoice.Device

    /**
     * The System Light/Dark switch. On brings the kept picks back, or with none kept puts the theme worn in its base's
     * pick; off keeps what is worn (`systemDark` says which pick) and keeps both picks, as the computer's switch does.
     */
    fun follow(on: Boolean, systemDark: Boolean) {
        if (on == following) return
        val current = _look.value
        if (on) {
            keepPicks(PhoneThemePicks.starting(kept, current, current.isDark(_ownThemes.value)))
            wear(LookChoice.Device)
        } else {
            keepPicks(_picks.value)
            wear(_picks.value.worn(systemDark))
        }
    }

    /** A press on a tile: under Device it sets the pick of the tile's own base; otherwise it is the one theme worn. */
    fun choose(look: LookChoice) {
        if (!following) return wear(look)
        val dark = look.isDark(_ownThemes.value) ?: return
        keepPicks(_picks.value.with(look, dark))
    }

    /** Every theme in the order Settings lists them: Dark, Light, the built-in themes, then Yours. */
    val looks: List<LookChoice> get() = LookChoice.themes + _ownThemes.value.map { LookChoice.Own(it.id) }

    /** The themes a Device pick's group offers, its own base's, Yours included. */
    fun looks(dark: Boolean): List<LookChoice> = looks.filter { it.isDark(_ownThemes.value) == dark }

    /**
     * The next choice before (-1) or after (1) the current one, kept at the ends, as the arrow keys move it. Under
     * Device the arrows move the Dark (`dark`) or Light pick within its own group.
     */
    fun step(offset: Int, dark: Boolean = false) {
        if (following) {
            val group = looks(dark)
            val at = group.indexOf(_picks.value.worn(dark))
            // A pick of the other base sits in no group of its own, so an arrow starts it at the group's first.
            val next = if (at < 0) group.firstOrNull() else group.getOrNull(at + offset)
            if (next != null) keepPicks(_picks.value.with(next, dark))
            return
        }
        val looks = looks
        val at = looks.indexOf(_look.value)
        if (at >= 0 && at + offset in looks.indices) wear(looks[at + offset])
    }

    /**
     * The computer with `pin` sent its own themes again. Another kept computer's list stays, so a pick from it survives
     * showing this one; a pick no kept computer lists any longer goes back to its base, as the computer's window does.
     */
    fun heard(themes: List<PhoneOwnTheme>, pin: String) {
        heardFrom = pin
        keep(lists + (pin to themes))
    }

    /** The kept computers changed: a forgotten one's own themes leave Yours with it. */
    fun kept(pins: Set<String>) = keep(lists.filterKeys { it in pins })

    private fun keep(next: Map<String, List<PhoneOwnTheme>>) {
        if (next != lists) { lists = next; PhoneOwnThemes.save(next, saved) }
        val together = PhoneOwnThemes.together(next, heardFrom)
        if (together == _ownThemes.value) return
        val current = _look.value
        val base = (current as? LookChoice.Own)?.let { own -> _ownThemes.value.firstOrNull { it.id == own.id } }
        _ownThemes.value = together
        if (current is LookChoice.Own && together.none { it.id == current.id }) {
            wear(when { base == null -> LookChoice.Device; base.isDark -> LookChoice.Dark; else -> LookChoice.Light })
        }
        // A pick no kept computer lists any longer wears its own plain Light or Dark, as on the computer.
        kept?.let { picks ->
            val left = picks.without { pick -> pick is LookChoice.Own && together.none { it.id == pick.id } }
            if (left != picks) keepPicks(left)
        }
    }

    /** What the window wears: `look`, or under Device the pick for Android's own mode. */
    fun worn(look: LookChoice, systemDark: Boolean): LookChoice =
        if (look == LookChoice.Device) _picks.value.worn(systemDark) else look

    /** Whether `look` draws dark, given the system's own setting for Device. */
    fun dark(look: LookChoice, systemDark: Boolean): Boolean = when (val shown = worn(look, systemDark)) {
        LookChoice.Device -> systemDark
        LookChoice.Dark -> true
        LookChoice.Light -> false
        is LookChoice.Theme -> shown.theme.isDark
        is LookChoice.Own -> _ownThemes.value.firstOrNull { it.id == shown.id }?.isDark ?: systemDark
    }

    /** The palette `look` draws. */
    fun palette(look: LookChoice, systemDark: Boolean): PhonePalette {
        val plain = if (dark(look, systemDark)) PhonePalette.Dark else PhonePalette.Light
        return when (val shown = worn(look, systemDark)) {
            is LookChoice.Theme -> shown.theme.palette
            is LookChoice.Own -> _ownThemes.value.firstOrNull { it.id == shown.id }
                ?.let { PhonePalette.of(it.tokens, plain, ::cssColor) } ?: plain
            else -> plain
        }
    }

    /** What a card's page takes as `colorTheme`: a built-in theme's id, an own theme's tokens, or null. */
    fun frameValue(look: LookChoice, systemDark: Boolean): JsonElement = when (val shown = worn(look, systemDark)) {
        is LookChoice.Theme -> JsonPrimitive(shown.theme.raw)
        is LookChoice.Own -> _ownThemes.value.firstOrNull { it.id == shown.id }
            ?.let { theme -> JsonObject(theme.tokens.mapValues { JsonPrimitive(it.value) }) } ?: JsonNull
        else -> JsonNull
    }
}

/** A CSS color as the computer writes its tokens: `#rgb`, `#rrggbb`, `#rrggbbaa` or `rgb()`/`rgba()`; else none. */
fun cssColor(text: String): Color? {
    val value = text.trim()
    if (value.startsWith("#")) {
        val hex = value.drop(1)
        val full = when (hex.length) {
            3 -> hex.map { "$it$it" }.joinToString("") + "ff"
            6 -> hex + "ff"
            8 -> hex
            else -> return null
        }
        val number = full.toLongOrNull(16) ?: return null
        return Color(
            red = ((number shr 24) and 0xff) / 255f, green = ((number shr 16) and 0xff) / 255f,
            blue = ((number shr 8) and 0xff) / 255f, alpha = (number and 0xff) / 255f,
        )
    }
    val match = Regex("""^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$""").find(value) ?: return null
    val (r, g, b) = match.destructured
    val alpha = match.groupValues[4].let { a ->
        when {
            a.isEmpty() -> 1f
            a.endsWith("%") -> a.dropLast(1).toFloatOrNull()?.div(100f)
            else -> a.toFloatOrNull()
        }
    } ?: return null
    val red = r.toFloatOrNull() ?: return null
    val green = g.toFloatOrNull() ?: return null
    val blue = b.toFloatOrNull() ?: return null
    return Color(red / 255f, green / 255f, blue / 255f, alpha.coerceIn(0f, 1f))
}
