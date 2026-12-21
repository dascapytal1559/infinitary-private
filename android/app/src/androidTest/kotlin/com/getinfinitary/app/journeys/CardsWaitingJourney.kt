package com.getinfinitary.app.journeys

import android.os.SystemClock
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiObject2
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The `cards-waiting` part (scripts/android-test-plan.ts), what the iPhone's `testCardWaitsForWork` checks for INF-396, the
 * captain: "after I have respond with my concerns to the card is it's no longer under my decision. It's now kind of waiting
 * for the workers, waiting for other cards to be ready" (docs/card-threads.md, "A card that waits for work").
 *
 * Data: two first mate decisions and the running task its answer names (tests/helpers/phoneCardWaits.ts); the captain's
 * concern under the first card, and the first mate's answer, which names that task for both.
 * Completion: the card being read stays in front and says what it waits for on its face and in its thread; both rows leave
 * Waiting on you, each saying it; the row opens its card again; and once the task closes both rows ask again.
 * The iPhone's also chooses on the waiting cards; here the deck's hold on such a choice is `PhoneBoardTest`'s.
 */
@RunWith(AndroidJUnit4::class)
class CardsWaitingJourney : Journey() {
    @Test fun aRepliedCardWaitsForTheWorkItsAnswerNames() {
        launchFresh()
        join()
        val fixture = home("card-waits-fixture")
        val title = fixture.getString("title")
        val ids = fixture.getJSONArray("rows")
        val rows = (0 until ids.length()).map { By.res("task-${ids.getString(it)}") }
        cardTitle(title)

        val answered = home("card-waits-answer")
        val waits = answered.getString("waits")
        val line = answered.getString("line")
        eventually("The face never said what its card waits for") {
            device.findObject(By.res("thread-cue"))?.accessibilityNodeInfo?.stateDescription?.toString() == line
        }
        cardTitle(title)
        picture("1-read-card-stays")
        tap(By.res("thread-cue"))
        assertEquals("The thread says what its card waits for\n${dump()}", line, requireVisible(By.res("thread-waiting")).text)
        picture("2-thread-says-what-it-waits-for")

        tab("tasks")
        for (row in rows) {
            eventually("The row never said \"$waits\"") { device.findObject(row)?.let(::spoken)?.contains(waits) == true }
        }
        requireAbsent(By.res("group-waiting"), "Nothing is left under Waiting on you")
        picture("3-tasks-while-they-wait")

        tap(rows.first())
        cardTitle(title)
        picture("4-opened-from-its-row")

        home("card-waits-end")
        tab("tasks")
        requireVisible(By.res("group-waiting"), "both decisions ask again")
        for (row in rows) {
            eventually("The row still says \"$waits\"") { device.findObject(row)?.let(::spoken)?.contains(waits) == false }
        }
        picture("5-tasks-once-the-work-ended")
    }

    /** The row's spoken label, which the Android row carries on a node inside the tagged one. */
    private fun spoken(node: UiObject2): String? =
        node.contentDescription?.takeIf { it.isNotEmpty() } ?: node.children.firstNotNullOfOrNull(::spoken)

    private fun eventually(why: String, check: () -> Boolean) {
        val deadline = SystemClock.uptimeMillis() + PHONE_MS
        while (SystemClock.uptimeMillis() < deadline) {
            if (runCatching(check).getOrDefault(false)) return
            SystemClock.sleep(250)
        }
        throw AssertionError("$why\n${dump()}")
    }

    private companion object {
        /** The iPhone's 20 seconds for the computer's push to reach the phone. */
        const val PHONE_MS = 20_000L
    }
}
