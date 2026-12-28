package com.getinfinitary.kit

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/**
 * The captain's Approve and build on the phone's own theme (the iPhone's `PhoneLookTests`): Device, Dark, Light, a
 * built-in color theme or one of the person's own, saved on the phone and starting on Device.
 */
class PhoneLookTest {
    /** The phone's preferences, as a later launch reads them again from the same map. */
    private class Saved(val values: MutableMap<String, String> = mutableMapOf()) : PhoneSaved {
        override fun read(key: String) = values[key]
        override fun write(key: String, value: String?) { if (value == null) values.remove(key) else values[key] = value }
    }

    @Before fun words() = EnglishWords.use()

    @Test fun startsOnMatchingTheDevice() = assertEquals(PhoneLook.Device, PhoneLook.saved(Saved()))

    @Test fun keepsEachChoiceAcrossReads() {
        val values = mutableMapOf<String, String>()
        for (look in PhoneLook.all) {
            look.save(Saved(values))
            assertEquals(look, PhoneLook.saved(Saved(values)))
        }
    }

    @Test fun readsAnUnknownChoiceAsTheDevice() =
        assertEquals(PhoneLook.Device, PhoneLook.saved(Saved(mutableMapOf(PhoneLook.KEY to "sepia"))))

    /**
     * Dark and Light as short as the computer's; Device, now the System Light/Dark switch, under the computer's own name
     * for that switch (INF-128).
     */
    @Test fun wordsAreTheCaptainsShortOnes() =
        assertEquals(listOf("System Light/Dark", "Dark", "Light"), PhoneLook.all.take(3).map { it.words })

    /**
     * INF-128, the phone's part of INF-39's approved plan: Device's light and dark picks are kept beside the theme, so
     * they survive the next launch and stay while another theme is chosen; one this build cannot read is its plain base.
     */
    @Test fun keepsDevicesTwoPicksAcrossLaunches() {
        val values = mutableMapOf<String, String>()
        assertNull(PhoneThemePicks.saved(Saved(values)))
        PhoneThemePicks(PhoneLook.Theme(PhoneColorTheme.`rosePineDawn`), PhoneLook.Own("own-old-terminal")).save(Saved(values))
        PhoneLook.Dark.save(Saved(values))
        assertEquals("rose-pine-dawn", values[PhoneThemePicks.LIGHT_KEY])
        assertEquals(
            PhoneThemePicks(PhoneLook.Theme(PhoneColorTheme.`rosePineDawn`), PhoneLook.Own("own-old-terminal")),
            PhoneThemePicks.saved(Saved(values)),
        )
        values[PhoneThemePicks.LIGHT_KEY] = "solarized"
        values[PhoneThemePicks.DARK_KEY] = "device"
        assertEquals(PhoneThemePicks.Plain, PhoneThemePicks.saved(Saved(values)))
    }

    /**
     * The computer's rule, which the phone keeps: Device wears the light pick in Light and the dark pick in Dark, either
     * base in either pick and the same theme in both.
     */
    @Test fun wearsThePickForTheDevicesMode() {
        val dracula = PhoneLook.Theme(PhoneColorTheme.`dracula`)
        assertEquals(dracula, PhoneThemePicks(dracula, dracula).worn(dark = false))
        assertEquals(
            PhoneLook.Theme(PhoneColorTheme.`tokyoNight`),
            PhoneThemePicks(PhoneLook.Theme(PhoneColorTheme.`oneLight`), PhoneLook.Theme(PhoneColorTheme.`tokyoNight`)).worn(dark = true),
        )
    }

    /**
     * Turning Device on with no picks kept puts the theme worn in its base's pick and leaves the other plain; kept picks
     * come back whatever was worn since.
     */
    @Test fun startingPutsTheWornThemeInItsBasesPick() {
        val dracula = PhoneLook.Theme(PhoneColorTheme.`dracula`)
        val dawn = PhoneLook.Theme(PhoneColorTheme.`rosePineDawn`)
        assertEquals(PhoneThemePicks(PhoneLook.Light, dracula), PhoneThemePicks.starting(null, dracula, wornDark = true))
        assertEquals(PhoneThemePicks(dawn, PhoneLook.Dark), PhoneThemePicks.starting(null, dawn, wornDark = false))
        val kept = PhoneThemePicks(PhoneLook.Theme(PhoneColorTheme.`oneLight`), PhoneLook.Theme(PhoneColorTheme.`nightOwl`))
        assertEquals(kept, PhoneThemePicks.starting(kept, dracula, wornDark = true))
        assertEquals(PhoneThemePicks.Plain, PhoneThemePicks.starting(null, PhoneLook.Own("own-gone"), wornDark = null))
    }

    /** INF-6888's part 3: the built-in themes under the makers' names the captain chose, in the computer's order. */
    @Test fun offersTheBuiltInThemesUnderTheirMakersNames() = assertEquals(
        listOf(
            "Rosé Pine", "Rosé Pine Moon", "Rosé Pine Dawn", "Catppuccin Latte", "Catppuccin Frappé",
            "Catppuccin Macchiato", "Catppuccin Mocha", "One Dark", "One Light", "Dracula", "Night Owl",
            "Night Owl Light", "Tokyo Night",
        ),
        PhoneLook.all.drop(3).map { it.words },
    )

    @Test fun keepsABuiltInThemeUnderTheComputersId() {
        val saved = Saved()
        PhoneLook.Theme(PhoneColorTheme.`dracula`).save(saved)
        assertEquals("dracula", saved.values[PhoneLook.KEY])
        saved.values[PhoneLook.KEY] = "tokyo-night"
        assertEquals(PhoneLook.Theme(PhoneColorTheme.`tokyoNight`), PhoneLook.saved(saved))
    }

    /** The plan trial's old green terminal, as the computer's own-themes read answers it, cut to three tokens, with a look. */
    @Test fun keepsAnOwnThemePickAndTheLastListAcrossLaunches() {
        val values = mutableMapOf<String, String>()
        PhoneLook.Own("own-old-terminal").save(Saved(values))
        assertEquals("own-old-terminal", values[PhoneLook.KEY])
        assertEquals(PhoneLook.Own("own-old-terminal"), PhoneLook.saved(Saved(values)))
        assertTrue(PhoneOwnThemes.saved(Saved(values)).isEmpty())
        val answer = PhoneJson.parse(
            """{"themes":[{"id":"own-old-terminal","name":"Old terminal","base":"dark","tokens":{"--bg-0":"#020a03","--accent":"#8dff9c","--line-1":"rgba(131, 202, 141, 0.2)"},"look":{"--corners":"0"}}]}""",
        )
        PhoneOwnThemes.save(mapOf("home-a" to PhoneOwnThemes.answer(answer)), Saved(values))
        assertEquals(
            mapOf("home-a" to listOf(PhoneOwnTheme(
                "own-old-terminal", "Old terminal", "dark",
                mapOf("--bg-0" to "#020a03", "--accent" to "#8dff9c", "--line-1" to "rgba(131, 202, 141, 0.2)"),
                mapOf("--corners" to "0"),
            ))),
            PhoneOwnThemes.saved(Saved(values)),
        )
    }

    /** The approved plan's look on the phone: a card's page takes it over the colors, and the app's own colors stay apart. */
    @Test fun aThemesLookReachesACardsPageOverItsColors() {
        val read = PhoneOwnThemes.answer(PhoneJson.parse(
            """{"themes":[{"id":"own-old-terminal","name":"Old terminal","base":"dark","tokens":{"--fg-1":"#3ddc5a","--fg-2":"#209a39"},"look":{"--corners":"0","--fg-2":"#3ddc5a"}}]}""",
        )).single()
        assertEquals(mapOf("--fg-1" to "#3ddc5a", "--corners" to "0", "--fg-2" to "#3ddc5a"), read.frameTokens)
        assertEquals("#209a39", read.tokens["--fg-2"])
    }

    /** Yours lists every kept computer's themes, the computer heard last first, and a theme whose id an earlier list gave once. */
    @Test fun listsEveryKeptComputersOwnThemesOnce() {
        fun theme(id: String, name: String) = PhoneOwnTheme(id, name, "dark", emptyMap())
        val lists = mapOf(
            "home-a" to listOf(theme("own-old-terminal", "Old terminal")),
            "home-b" to listOf(theme("own-solar", "Solar"), theme("own-old-terminal", "Old terminal again")),
        )
        assertEquals(listOf("Solar", "Old terminal again"), PhoneOwnThemes.together(lists, first = "home-b").map { it.name })
        assertEquals(listOf("Old terminal", "Solar"), PhoneOwnThemes.together(lists, first = "home-a").map { it.name })
    }
}

/**
 * Part 4 of the plan to hand a whole set of pictures to a running task (the iPhone's `PhonePictureBudgetTests`): the
 * pickers offer the larger set when the home lists `message-picture-sets`, and four otherwise. A 2,048-pixel photo at
 * quality 0.85 runs about 1.2 MB, and one may reach the 5 MB each picture is allowed.
 */
class PhonePictureBudgetTest {
    private val photo = 1_200_000
    private val largest = 5_000_000

    @Test fun aHomeThatTakesSetsKeepsNinePhotosAndAnOlderOneFour() {
        val nine = List(9) { photo }
        assertEquals(9, PhonePictureBudget.kept(nine, sets = true) { it }.size)
        assertEquals(4, PhonePictureBudget.kept(nine, sets = false) { it }.size)
    }

    /** On Android a set is the captain's cap of 12 MB (12,000,000 bytes): two of 5 MB fit, a third passes it, and 1 MB still fits after. */
    @Test fun aSetPastTwelveMegabytesKeepsTheOnesThatStillFit() {
        val given = listOf(largest, largest, largest, 1_000_000)
        assertEquals(listOf(largest, largest, 1_000_000), PhonePictureBudget.kept(given, sets = true) { it })
    }

    /** A full set as base64, with the longest words at three bytes a character, fits one message OkHttp sends. */
    @Test fun aFullSetAndTheLongestWordsFitOneMessage() {
        val base64 = (PhonePictureBudget.SET_BYTES + 2) / 3 * 4
        assertTrue(base64 + 3 * PhoneLimits.text + 64 * 1024 <= PhoneSocket.MOST_BYTES)
    }

    @Test fun thePickerHandsOverAnyNumberOnlyToAHomeThatTakesSets() {
        assertNull(PhonePictureBudget.selectionLimit(listOf(photo), sets = true))
        assertEquals(3, PhonePictureBudget.selectionLimit(listOf(photo), sets = false))
        assertEquals(4, PhonePictureBudget.selectionLimit(emptyList(), sets = false))
    }

    @Test fun photosStayOnPastFourOnlyForAHomeThatTakesSets() {
        val four = List(4) { photo }
        assertTrue(PhonePictureBudget.hasRoom(four, sets = true))
        assertFalse(PhonePictureBudget.hasRoom(four, sets = false))
        assertFalse(PhonePictureBudget.hasRoom(listOf(largest, largest, 2_000_000), sets = true))
    }
}
