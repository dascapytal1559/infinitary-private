package com.getinfinitary.app

import com.getinfinitary.kit.PhoneColorTheme
import com.getinfinitary.kit.PhoneLook as LookChoice
import com.getinfinitary.kit.PhoneOwnTheme
import com.getinfinitary.kit.PhoneSaved
import com.getinfinitary.kit.PhoneThemePicks
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * INF-128, the phone's part of INF-39's approved plan, as the iPhone's `PhoneColorThemeTests` hold it: under Device the
 * phone wears its light pick while Android is in Light and its dark pick while it is in Dark, the System Light/Dark
 * switch keeps both picks, and a press on a tile sets the pick of the tile's own base.
 */
class PhoneThemePicksTest {
    /** The phone's preferences, as a later launch reads them again from the same map. */
    private class Saved(val values: MutableMap<String, String> = mutableMapOf()) : PhoneSaved {
        override fun read(key: String) = values[key]
        override fun write(key: String, value: String?) { if (value == null) values.remove(key) else values[key] = value }
    }

    private val dracula = LookChoice.Theme(PhoneColorTheme.`dracula`)
    private val dawn = LookChoice.Theme(PhoneColorTheme.`rosePineDawn`)

    @Test fun deviceWearsTheLightPickInLightAndTheDarkPickInDark() {
        // A phone that wore Dracula before Device had picks.
        val values = mutableMapOf(LookChoice.KEY to "dracula")
        val appearance = PhoneAppearance(Saved(values))
        appearance.follow(true, systemDark = false)
        appearance.choose(dawn)
        assertEquals("The Light theme pick by day", dawn, appearance.worn(appearance.look.value, systemDark = false))
        assertEquals("The Dark theme pick, which Dracula took on turning on", dracula, appearance.worn(appearance.look.value, systemDark = true))
        appearance.choose(LookChoice.Theme(PhoneColorTheme.`tokyoNight`))
        assertEquals(PhoneThemePicks(dawn, LookChoice.Theme(PhoneColorTheme.`tokyoNight`)), appearance.picks.value)
        assertEquals("Both picks after a relaunch", appearance.picks.value, PhoneAppearance(Saved(values)).picks.value)
        assertEquals("Device, which an older build reads as plain following", "device", values[LookChoice.KEY])
    }

    /** The computer's switch, as the phone keeps it: off keeps what is worn and both picks; on again brings them back. */
    @Test fun turningDeviceOffKeepsWhatIsWornAndBothPicks() {
        val appearance = PhoneAppearance(Saved(mutableMapOf(LookChoice.KEY to "light")))
        appearance.follow(true, systemDark = true)
        appearance.choose(LookChoice.Theme(PhoneColorTheme.`oneLight`))
        appearance.choose(LookChoice.Theme(PhoneColorTheme.`nightOwl`))
        appearance.follow(false, systemDark = true)
        assertEquals("Off wears what was worn", LookChoice.Theme(PhoneColorTheme.`nightOwl`), appearance.look.value)
        appearance.choose(LookChoice.Theme(PhoneColorTheme.`catppuccinLatte`))
        appearance.follow(true, systemDark = true)
        assertEquals(
            PhoneThemePicks(LookChoice.Theme(PhoneColorTheme.`oneLight`), LookChoice.Theme(PhoneColorTheme.`nightOwl`)),
            appearance.picks.value,
        )
    }

    /** An own theme in a pick that no kept computer lists any longer wears that pick's plain Light or Dark. */
    @Test fun aRemovedOwnThemeLeavesItsPickPlain() {
        val appearance = PhoneAppearance(Saved(mutableMapOf(LookChoice.KEY to "one-light")))
        appearance.heard(listOf(PhoneOwnTheme("own-old-terminal", "Old terminal", "dark", emptyMap())), "home-a")
        appearance.follow(true, systemDark = false)
        appearance.choose(LookChoice.Own("own-old-terminal"))
        assertEquals(PhoneThemePicks(LookChoice.Theme(PhoneColorTheme.`oneLight`), LookChoice.Own("own-old-terminal")), appearance.picks.value)
        appearance.heard(emptyList(), "home-a")
        assertEquals(PhoneThemePicks(LookChoice.Theme(PhoneColorTheme.`oneLight`), LookChoice.Dark), appearance.picks.value)
    }

    /** With the tiles focused, the arrows move the ringed pick within its own group and leave the other pick alone. */
    @Test fun theArrowsMoveOnlyTheRingedPick() {
        // A new phone starts on Device with plain picks.
        val appearance = PhoneAppearance(Saved())
        appearance.step(1, dark = true)
        // The Dark theme group is Dark, then the dark built-in themes in the computer's order, Rosé Pine first.
        assertEquals(PhoneThemePicks(LookChoice.Light, LookChoice.Theme(PhoneColorTheme.`rosePine`)), appearance.picks.value)
        appearance.step(-1, dark = true)
        appearance.step(-1, dark = true)
        assertEquals("Kept at the group's first", PhoneThemePicks.Plain, appearance.picks.value)
    }
}
