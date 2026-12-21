package com.getinfinitary.app

import android.app.Application
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.onNodeWithTag
import com.getinfinitary.kit.StandInComputer
import com.getinfinitary.kit.list
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The captain's report on a real priority card: "when I opened the card, it does not say priority. It just says
 * decision". The Mac's chip reads Priority on such a card, and Ended once its author ends it.
 * Data: the fixture's first mate decision under the priority number the computer saves for each kind of card.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(application = Application::class, sdk = [35], qualifiers = "w411dp-h891dp-420dpi")
class PriorityCardKindTest : PhoneScreenFixture() {
    private fun reads(words: String, picture: String, vararg fields: Pair<String, Any>) {
        val card: JsonElement = JsonObject(StandInComputer.home.list[0].jsonObject + fields.associate { (key, value) -> key to StandInComputer.json(value) })
        inReach(StandInComputer(), cards = JsonArray(listOf(card)))
        picture(picture)
        compose.onNodeWithTag("card-kind").assertTextEquals(words)
    }

    @Test fun aPriorityCardReadsPriority() =
        reads("Priority", "card-kind-priority", "title" to "The harbour lights are out", "priority" to 1_000_000)

    @Test fun anOrdinaryDecisionReadsDecision() = reads("Decision", "card-kind-decision", "priority" to 30)

    @Test fun anEndedPriorityCardReadsEnded() = reads(
        "Ended", "card-kind-priority-ended", "title" to "The harbour lights are out", "priority" to 1_000_000,
        "ended" to mapOf("line" to "The first mate closed this card", "at" to 1_797_199_000_000),
    )
}
