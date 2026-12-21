package com.getinfinitary.kit

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.serialization.json.JsonElement

/**
 * One thing a card waits for once its author's answer named it: a task by its key, or another card
 * (docs/card-threads.md, "A card that waits for work").
 */
data class PhoneCardWaitName(val kind: String, val label: String) {
    companion object {
        fun read(value: JsonElement): PhoneCardWaitName = PhoneFields.of(value).let { PhoneCardWaitName(it.string("kind"), it.string("label")) }

        /** The Mac's `cardWaitWords` (src/shared/cardWait.ts): a Tasks row, its record and the card's thread all read this. */
        fun words(on: List<PhoneCardWaitName>): String {
            fun named(kind: String) = PhoneFormats.list(on.filter { it.kind == kind }.map { it.label })
            val tasks = named("task")
            val cards = named("card")
            return when {
                cards.isEmpty() -> PhoneMessages.cardWaitsForWork(on = tasks)
                tasks.isEmpty() -> PhoneMessages.cardWaitsForAnswer(cards = cards)
                else -> PhoneMessages.cardWaitsForWorkAndAnswer(cards = cards, on = tasks)
            }
        }
    }
}

/** A task's card that waits for work, off the captain's stack (the Mac's `cardWaitViewSchema`, src/shared/tasks.ts). */
data class PhoneCardWait(val cardId: String, val on: List<PhoneCardWaitName>, val since: Double) {
    val words: String get() = PhoneCardWaitName.words(on)

    companion object {
        fun read(value: JsonElement): PhoneCardWait {
            val f = PhoneFields.of(value)
            return PhoneCardWait(f.string("cardId"), f.list("on", PhoneCardWaitName::read), f.double("since"))
        }
    }
}

/**
 * On the captain's stack, as the Mac's `onStage`: a new card waits for its author's close-out, but one sent back with a
 * reply stays.
 */
val PhoneCard.onStage: Boolean get() = awaiting == null || sentBackAt != null

/** Off the stack until work its author named ends; its buttons stay live, so the captain can decide early. */
val PhoneCard.waitsForWork: Boolean get() = awaiting == "work" && !value["waitsFor"].isNull

/** The work it waits for still goes on, so its author is not at work on it. */
internal val PhoneCard.holdsForWork: Boolean get() = waitsForWork && value["waitsFor"]["over"].isNull

/**
 * The cards that wait for work and that Home still shows on this device (docs/card-threads.md, "A card that waits for
 * work"); nothing else counts them. `opened` is the one the captain opened, or was reading as its wait began, until they
 * move on from it. `deciding` holds the cards whose choice Swipe to decide's deck holds for Undo or is sending. Each stays
 * whichever card is `opened`: off the stack, the deck would drop its choice unsent.
 */
data class PhoneWaitingOnHome(val opened: String? = null, val deciding: Set<String> = emptySet()) {
    fun shows(card: PhoneCard): Boolean = card.waitsForWork && (card.id == opened || card.id in deciding)

    internal fun open(card: String, among: List<PhoneCard>): PhoneWaitingOnHome =
        if (among.any { it.id == card && it.waitsForWork }) copy(opened = card) else this

    internal fun leave(card: String): PhoneWaitingOnHome = if (opened == card) copy(opened = null) else this

    /** The cards went from `before` to `now` while the captain was `reading` one. */
    internal fun settle(reading: String?, before: List<PhoneCard>, now: List<PhoneCard>): PhoneWaitingOnHome {
        if (opened != null) return copy(opened = null).open(opened, now)
        if (reading == null || before.none { it.id == reading && it.onStage }) return this
        return open(reading, now)
    }
}

/** The thread's line while it waits (the Mac's `threadWaitWords`); null on every other card. */
val PhoneCard.waitLine: String? get() {
    if (!waitsForWork || isPast) return null
    if (!holdsForWork) return PhoneMessages.cardThreadWaitWorkOver()
    val on = value["waitsFor"]["on"].list.mapNotNull { entry ->
        entry["kind"].text?.let { kind -> entry["label"].text?.let { PhoneCardWaitName(kind, it) } }
    }
    return PhoneMessages.cardThreadWaitWork(waits = PhoneCardWaitName.words(on))
}

/** A session's one `PhoneWaitingOnHome`, which only these moves change. */
class PhoneWaitingHome {
    private val state = MutableStateFlow(PhoneWaitingOnHome())
    val flow: StateFlow<PhoneWaitingOnHome> = state.asStateFlow()

    /** The card Home shows now, read by `settle` from the thread that folds the cards. */
    @Volatile var reading: String? = null

    fun open(card: String, cards: List<PhoneCard>) { state.update { it.open(card, cards) } }
    fun leave(card: String) { state.update { it.leave(card) } }
    fun deciding(cards: Set<String>) { state.update { it.copy(deciding = cards) } }
    fun settle(before: List<PhoneCard>, now: List<PhoneCard>) { state.update { it.settle(reading, before, now) } }
    fun reset() { state.value = PhoneWaitingOnHome() }
}
