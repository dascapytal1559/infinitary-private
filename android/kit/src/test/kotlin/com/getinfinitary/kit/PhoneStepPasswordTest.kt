package com.getinfinitary.kit

import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonElement
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/**
 * Run with password on an administrator step's card, answered on the phone (docs/required-actions.md, "Run with
 * password"; the captain asked to type an administrator password securely in the app, INF-197). The card is as
 * `requiredActionCard` writes it: the button's host effect names the task, generation, one-time pass and computers, and a
 * press sends the typed password with that pass in its own request, never as a card choice.
 */
class PhoneStepPasswordTest {
    @Before fun words() = EnglishWords.use()

    private class Home(private val answer: JsonElement) : PhoneStepPassword.Home {
        val sent = mutableListOf<JsonElement>()
        override suspend fun send(input: JsonElement): JsonElement { sent += input; return answer }
    }

    private val press = mapOf(
        "task" to "INF-196", "generation" to 2, "pass" to "pass-1",
        "computers" to listOf(mapOf("id" to "this-mac", "name" to "ZM4"), mapOf("id" to "dev-2", "name" to "Build box")),
    )

    private fun card(
        author: String = "firstmate",
        op: String = "run-step-password",
        arg: Any = press,
        defaultPassword: Boolean = false,
        extraActions: List<Map<String, Any>> = listOf(
            mapOf("id" to "defer", "label" to "Not now", "effect" to mapOf("kind" to "host", "op" to "defer-required-action", "arg" to "INF-196")),
        ),
    ) = PhoneCard.read(json(mapOf(
        "id" to "card-step-1", "author" to author, "title" to "Run xcodebuild -runFirstLaunch", "body" to "<p>Runs as administrator.</p>", "awaiting" to "captain",
        "actions" to listOf(
            buildMap {
                put("id", "password"); put("label", "Run with password")
                put("variant", if (defaultPassword) "primary" else "secondary")
                if (defaultPassword) put("default", true)
                put("effect", mapOf("kind" to "host", "op" to op, "arg" to PhoneJson.write(json(arg))))
            },
        ) + extraActions,
    )))

    @Test fun theCardsButtonNamesTheStepsPassAndComputers() {
        val step = PhoneStepPassword.of(card())!!
        assertEquals("password", step.actionId)
        assertEquals("pass-1", step.pass)
        assertEquals(2, step.generation)
        assertEquals(listOf("ZM4", "Build box"), step.computers.map { it.name })
        assertTrue(PhoneStepPassword.isRun(card().actions[0]))
        assertFalse(PhoneStepPassword.isRun(card().actions[1]))
        // A card another author wrote, or a press with no computer, draws no field.
        assertNull(PhoneStepPassword.of(card(author = "host")))
        assertNull(PhoneStepPassword.of(card(arg = press + ("computers" to emptyList<Any>()))))
        assertNull(PhoneStepPassword.of(card(op = "run-step-terminal")))
    }

    @Test fun aPressSendsThePasswordWithThePassInItsOwnRequest() = runTest {
        val step = PhoneStepPassword.of(card())!!
        val home = Home(json(mapOf("started" to true)))
        assertEquals(PhoneStepPassword.Outcome.Started, step.run("dev-2", "hunter2\n", home))
        // A line break pasted at the end is dropped, and nothing but the five fields goes.
        assertEquals(json(mapOf("task" to "INF-196", "generation" to 2, "pass" to "pass-1", "computer" to "dev-2", "password" to "hunter2")), home.sent.single())
    }

    @Test fun aRefusalComesBackInTheComputersWordsAndNothingEmptyOrBrokenIsSent() = runTest {
        val step = PhoneStepPassword.of(card())!!
        val refused = Home(json(mapOf("started" to false, "words" to "ZM4 did not accept the password, so nothing ran. Type it again.")))
        assertEquals(PhoneStepPassword.Outcome.Refused("ZM4 did not accept the password, so nothing ran. Type it again."), step.run("this-mac", "wrong", refused))
        val silent = Home(json(mapOf("started" to false)))
        assertEquals(PhoneStepPassword.Outcome.Refused("This step changed since its card was drawn. Type the password again on the newest card."), step.run("this-mac", "x", silent))
        assertEquals(PhoneStepPassword.Outcome.Empty, step.run("this-mac", "\n", silent))
        assertEquals(PhoneStepPassword.Outcome.Refused("A password is one line. Type it again."), step.run("this-mac", "one\ntwo", silent))
        assertEquals(1, silent.sent.size)
    }

    @Test fun thePhoneListsTheChangeAndNamesTheRequestItSendsOn() {
        assertTrue(PhoneContract.administratorStep in PhoneSession.HELLO_CHANGES)
        assertEquals("inf:cards:step-password", PhoneCardRequest.`stepPassword`.raw)
        assertTrue(PhoneCardRequest.`stepPassword`.changes)
    }

    /**
     * INF-230 (matching iOS PhoneSwipeToDecide): with Swipe to decide on, a throw toward main or other never directly
     * presses Run with password; only a tap on the button sends the typed password.
     */
    @Test fun aThrowNeverPressesRunWithPassword() {
        // Real terminal-completion step card (`requiredActionCard.ts`): Run with password is the default beside Not now and It failed.
        val terminalStep = card(
            defaultPassword = true,
            extraActions = listOf(
                mapOf("id" to "defer", "label" to "Not now", "variant" to "secondary", "effect" to mapOf("kind" to "host", "op" to "defer-required-action", "arg" to "INF-196")),
                mapOf("id" to "failed", "label" to "It failed", "variant" to "secondary"),
            ),
        )
        assertTrue(PhoneSwipeDecision.isSecretAction(terminalStep.actions[0], isSecretsApproval = false))
        assertEquals(PhoneSwipeOutcome.Resist(PhoneSwipeBlockReason.TakesATap), PhoneSwipeDecision.resolve(terminalStep, PhoneSwipeSide.TowardMain, PhoneSwipeCardState()))
        assertEquals(PhoneSwipeOutcome.Resist(PhoneSwipeBlockReason.TakesATap), PhoneSwipeDecision.resolve(terminalStep, PhoneSwipeSide.TowardMain, PhoneSwipeCardState(showsBack = true)))
        // Non-default Run with password as the sole other choice opens the menu instead of pressing it on a throw.
        val soleOther = card(
            defaultPassword = false,
            extraActions = listOf(mapOf("id" to "confirm", "label" to "Done", "variant" to "primary", "default" to true)),
        )
        assertEquals(
            PhoneSwipeOutcome.OpenMenu(listOf(PhoneSwipeMenuRow(soleOther.actions[0], false))),
            PhoneSwipeDecision.resolve(soleOther, PhoneSwipeSide.TowardOther, PhoneSwipeCardState()),
        )
    }

    /** INF-230: the back's foot hides Run with password, so a throw from the back leaves it out of the menu and never presses it. */
    @Test fun theThreadsFootLeavesRunWithPasswordOnTheFace() {
        // Real manual-completion step card (`requiredActionCard.ts`): Run with password is non-default beside Not now, It failed and the default confirm button.
        val manualStep = card(
            defaultPassword = false,
            extraActions = listOf(
                mapOf("id" to "defer", "label" to "Not now", "variant" to "secondary", "effect" to mapOf("kind" to "host", "op" to "defer-required-action", "arg" to "INF-196")),
                mapOf("id" to "failed", "label" to "It failed", "variant" to "secondary"),
                mapOf("id" to "confirm", "label" to "Done", "variant" to "primary", "default" to true),
            ),
        )
        val front = PhoneSwipeDecision.resolve(manualStep, PhoneSwipeSide.TowardOther, PhoneSwipeCardState()) as PhoneSwipeOutcome.OpenMenu
        assertEquals(listOf("password", "defer", "failed"), front.rows.map { it.id })
        val back = PhoneSwipeDecision.resolve(manualStep, PhoneSwipeSide.TowardOther, PhoneSwipeCardState(showsBack = true)) as PhoneSwipeOutcome.OpenMenu
        assertEquals(listOf("defer", "failed"), back.rows.map { it.id })
        // When Run with password was the only non-default button, hiding it on the back leaves no other choice to throw.
        val soleOther = card(
            defaultPassword = false,
            extraActions = listOf(mapOf("id" to "confirm", "label" to "Done", "variant" to "primary", "default" to true)),
        )
        assertEquals(
            PhoneSwipeOutcome.Resist(PhoneSwipeBlockReason.TakesATap),
            PhoneSwipeDecision.resolve(soleOther, PhoneSwipeSide.TowardOther, PhoneSwipeCardState(showsBack = true)),
        )
    }
}
