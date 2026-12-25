package com.getinfinitary.app.journeys

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.uiautomator.By
import org.junit.Assert.assertNotEquals
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The `cards-step-password` part (scripts/android-test-plan.ts), what the iPhone's `testStepPasswordFieldEmpties` checks
 * (INF-197's approved plan, the captain: "T3code has a feature that allows me to enter passwords securely for situations
 * like this."): the masked field under an administrator step's command holds a typed password only until the press
 * sends it, until the card is drawn again with a new one-time pass, and until the card is left.
 *
 * Data: the real home's administrator step on this computer and a stand-in sudo that accepts one invented password
 * (tests/helpers/phoneStepPassword.ts); only a wrong one is typed. Completion: after each of the three, the field reads
 * as it did before anything was typed.
 */
@RunWith(AndroidJUnit4::class)
class CardsStepPasswordJourney : SecretsJourney() {
    @Test fun stepPasswordFieldEmpties() {
        launchFresh()
        join()
        val asked = home("step-password")
        val title = asked.getString("title")
        val wrong = asked.getString("wrong")
        showDrawnCard(title)
        // A masked field reads one dot a character once it holds anything; empty, it reads as it does here.
        val empty = onCard(title, FIELD, "the masked password field").text
        picture("0-step-password-empty")

        // Pressed: the wrong password goes, and the field is empty for the next try.
        type(title, wrong, empty)
        picture("1-step-password-typed")
        reveal(RUN, "Run with password").tapWhenStill()
        // The press takes the card off the phone while the command runs; the stand-in sudo refuses the wrong password
        // and the home raises the card again. The card still on screen at the press is the one the home takes down; the
        // card raised again carries the home's thread line about the refused run, which the first card never had.
        showDrawnCard(title)
        reveal(By.res("thread-cue"), "the thread's line about the refused run")
        emptied(title, empty, "Run with password left the password in the field")
        picture("2-step-password-refused")

        // Drawn again with a new pass.
        type(title, wrong, empty)
        home("step-password-redraw")
        emptied(title, empty, "A card drawn again kept the password")

        // Left: the Tasks tab shown, then Home again.
        type(title, wrong, empty)
        tab("tasks")
        if (!waitForGone(By.res(FIELD))) throw AssertionError("The password field stayed in the Tasks tab\n${dump()}")
        tab("home")
        showDrawnCard(title)
        emptied(title, empty, "Leaving the card kept the password")
        picture("3-step-password-left")
    }

    /**
     * Fills the masked field, its caret placed by a press. The words go in whole, as the secret ask's field takes them,
     * since a password keyboard can repeat what `input text` types.
     */
    private fun type(card: String, words: String, empty: String?) {
        onCard(card, FIELD, "the masked password field").tapWhenStill()
        eventually("The masked field never took the caret") { device.findObject(By.res(FIELD))?.isFocused == true }
        device.findObject(By.res(FIELD)).text = words
        eventually("The masked field never held the typed password") { device.findObject(By.res(FIELD))?.text?.length == words.length }
        assertNotEquals("The password was not typed\n${dump()}", empty, device.findObject(By.res(FIELD))?.text)
    }

    /**
     * Waits until the card's field reads as it did before anything was typed. The home takes the card down while a
     * command runs and raises it again, so the field is read once it is back.
     */
    private fun emptied(card: String, empty: String?, why: String) {
        eventually(why, 20_000) { onCard(card, FIELD, "the masked password field").text == empty }
    }

    private companion object {
        const val FIELD = "step-password"
        const val RUN = "card-action-run-with-password"
    }
}
