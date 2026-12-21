package com.getinfinitary.app

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.snapshotFlow
import com.getinfinitary.kit.PhoneCard
import com.getinfinitary.kit.PhoneSession
import com.getinfinitary.kit.movedOn
import com.getinfinitary.kit.onStage
import com.getinfinitary.kit.waitsForWork
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.dropWhile
import kotlinx.coroutines.flow.first

/**
 * The stage's rule: cards awaiting their author leave it unless sent back, and cards put aside wait on their task's row. The
 * card that waits for work open on this device, `opened`, shows among them.
 */
fun onStage(cards: List<PhoneCard>, opened: String? = null): List<PhoneCard> =
    cards.filter { !it.isPast && if (it.onStage) !it.minimized else it.id == opened && it.waitsForWork }

/**
 * Lets the card that waits for work go once the captain has moved on from it: `rests` is the card in front at rest, and
 * `deciding` the cards whose choice the deck holds or is sending (`movedOn`).
 */
@Composable
internal fun LeaveWaiting(session: PhoneSession, deciding: Set<String> = emptySet(), rests: () -> String?) {
    val front by rememberUpdatedState(rests)
    val decided by rememberUpdatedState(deciding)
    LaunchedEffect(session) {
        session.openedWaiting.collectLatest { opened ->
            if (opened == null) return@collectLatest
            snapshotFlow { front() to decided }.dropWhile { (shown) -> shown != opened }
                .first { (shown, choices) -> movedOn(opened, shown, choices) }
            session.leaveWaiting(opened)
        }
    }
}
