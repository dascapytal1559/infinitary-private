package com.getinfinitary.app

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.snapshotFlow
import com.getinfinitary.kit.PhoneCard
import com.getinfinitary.kit.PhoneSession
import com.getinfinitary.kit.PhoneWaitingOnHome
import com.getinfinitary.kit.onStage
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.dropWhile
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

/**
 * The stage's rule: cards awaiting their author leave it unless sent back, and cards put aside wait on their task's row. The
 * cards that wait for work and that this device still shows, `waiting`, are among them.
 */
fun onStage(cards: List<PhoneCard>, waiting: PhoneWaitingOnHome = PhoneWaitingOnHome()): List<PhoneCard> =
    cards.filter { !it.isPast && if (it.onStage) !it.minimized else waiting.shows(it) }

/** Lets the card that waits for work go once the captain has moved on from it: `rests` is the card in front at rest. */
@Composable
internal fun LeaveWaiting(session: PhoneSession, rests: () -> String?) {
    val front by rememberUpdatedState(rests)
    LaunchedEffect(session) {
        session.waitingOnHome.map { it.opened }.distinctUntilChanged().collectLatest { opened ->
            if (opened == null) return@collectLatest
            snapshotFlow { front() }.filterNotNull().dropWhile { it != opened }.first { it != opened }
            session.leaveWaiting(opened)
        }
    }
}
