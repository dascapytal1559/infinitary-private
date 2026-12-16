package com.getinfinitary.kit

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive

/**
 * An administrator step's Run with password (docs/required-actions.md, "Run with password"), as the computer's
 * `StepPasswordField` draws it: one masked field under the step's command, labelled with the computer's name. A press
 * sends the typed password with the card's one-time pass in its own request, never as a card choice, so it never reaches
 * a card answer, its thread or the task record. Nothing here keeps a password after the call.
 */
data class PhoneStepPassword(
    /** The Run with password button's id; the press is never sent to the card as this choice. */
    val actionId: String,
    val task: String,
    val generation: Int,
    /** The button's one-time pass, spent by the run it starts. */
    val pass: String,
    /** The Mac and Linux computers the step names, which the person picks among when there are several. */
    val computers: List<Computer>,
) {
    data class Computer(val id: String, val name: String)

    /** The result of one press, in the words the phone shows beside the buttons. */
    sealed interface Outcome {
        data object Started : Outcome
        /** Nothing typed but line breaks: nothing is sent, and the field is for the person to fill. */
        data object Empty : Outcome
        data class Refused(val words: String) : Outcome
    }

    /** Sends one request: the card's pass and the password for `computer`, which the computer answers or refuses in its words. */
    fun interface Home {
        suspend fun send(input: JsonElement): JsonElement
    }

    /**
     * A password is one line, which sudo reads up to its break; a break pasted at the end is dropped, one inside is refused
     * with the computer's own words before anything is sent.
     */
    suspend fun run(computer: String, typed: String, home: Home): Outcome {
        val password = typed.trimEnd('\r', '\n')
        if (password.isEmpty()) return Outcome.Empty
        if ('\r' in password || '\n' in password) return Outcome.Refused(PhoneMessages.`cardRequiredActionPasswordOneLine`())
        val answer = home.send(
            PhoneJson.obj(
                "task" to JsonPrimitive(task), "generation" to JsonPrimitive(generation), "pass" to JsonPrimitive(pass),
                "computer" to JsonPrimitive(computer), "password" to JsonPrimitive(password),
            ),
        )
        return if (answer["started"].flag) Outcome.Started else Outcome.Refused(answer["words"].text ?: PhoneMessages.`cardRequiredActionPasswordChanged`())
    }

    companion object {
        /** The press a card carries, or null: only the first mate's own step card whose button names the step the way the computer writes it. */
        fun of(card: PhoneCard): PhoneStepPassword? {
            if (card.author != "firstmate") return null
            for (action in card.actions.filter(::isRun)) {
                val id = action["id"].text ?: return null
                val press = action["effect"]["arg"].text?.let { runCatching { PhoneJson.parse(it) }.getOrNull() } ?: return null
                val computers = press["computers"].list.mapNotNull { entry ->
                    val computer = entry["id"].text ?: return@mapNotNull null
                    Computer(computer, entry["name"].text ?: computer)
                }
                val task = press["task"].text ?: return null
                val generation = press["generation"].numeric?.toInt() ?: return null
                val pass = press["pass"].text ?: return null
                return if (computers.isEmpty()) null else PhoneStepPassword(id, task, generation, pass, computers)
            }
            return null
        }

        /** Whether this button is a step's Run with password, whose press sends the typed password, never a card choice. */
        fun isRun(action: JsonElement): Boolean = action["effect"]["kind"].text == "host" && action["effect"]["op"].text == "run-step-password"
    }
}

/** The session as the place a password press goes: its own change request, which the computer answers with whether it started. */
val PhoneSession.stepPasswordHome: PhoneStepPassword.Home
    get() = PhoneStepPassword.Home { input -> change(PhoneCardRequest.`stepPassword`, listOf(input)) }
