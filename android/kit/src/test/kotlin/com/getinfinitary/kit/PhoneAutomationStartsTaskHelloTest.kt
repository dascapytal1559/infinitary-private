package com.getinfinitary.kit

import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/**
 * A computer leaves a rule that starts a task out of the list it sends a phone whose hello does not list the change, so
 * the phone's Automation page shows such a rule only when its hello does (docs/automation.md, "A rule that starts a
 * task": Settings shows the ending on the computer and the phone).
 */
class PhoneAutomationStartsTaskHelloTest {
    private val mac = JoinedMac(listOf("192.168.1.20:47623"), "a".repeat(43), "phone-1", "Studio")

    @Before fun words() = EnglishWords.use()

    private fun TestScope.session(computer: StandInComputer) = PhoneSession(
        mac = mac,
        dialer = { computer },
        scope = backgroundScope,
        appVersion = "1.0.0",
        now = { testScheduler.currentTime },
        wall = { testScheduler.currentTime },
        random = { 1.0 },
        decoding = StandardTestDispatcher(testScheduler),
    )

    @Test fun theHelloListsRulesThatStartATaskSoTheyArrive() = runTest {
        val computer = StandInComputer()
        val session = session(computer)
        session.start(); runCurrent()
        val hello = computer.sent.first { it["t"].text == "hello" }
        assertTrue(
            "The hello lists automation-starts-a-task, or the computer leaves such a rule out of the phone's list",
            hello["changes"].list.any { it.text == "automation-starts-a-task" },
        )
        session.stop(); runCurrent()
    }
}
