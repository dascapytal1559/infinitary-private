package com.getinfinitary.kit

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * INF-623: the programs the crew runs on every computer and their updates, as `inf:program-updates:status` answers them
 * (`programUpdatesViewSchema` in src/shared/programUpdates.ts), the iPhone's `PhoneProgramUpdates`. A computer answers
 * it when its welcome lists `program-updates`; the phone shows "Update N computers?" with the same table the desktop's
 * notice draws (docs/android.md, "Updating the programs the crew runs").
 */
data class PhoneProgramUpdates(val computers: List<Computer>) {
    /** `deviceId` is null for the first mate's own computer; `needsInfinitary` is one too old to say which it runs. */
    data class Computer(
        val deviceId: String?,
        val name: String,
        val needsInfinitary: Boolean = false,
        val programs: List<Program>,
    )

    /** `step` is an open list (`programStepSchema`): a word this phone does not know shows the versions alone. */
    data class Program(
        val program: String,
        val name: String,
        val version: String? = null,
        val newest: String? = null,
        val minimum: String? = null,
        val offered: Boolean,
        val step: String? = null,
        val refused: String? = null,
        val output: String? = null,
    )

    /**
     * The table's rows, as `updateList` orders them: each computer with a program offered, updating or just done,
     * showing only those, then each computer too old to say which it runs.
     */
    val listed: List<Computer>
        get() = computers.map { it.copy(programs = it.programs.filter { row -> row.offered || row.step != null }) }
            .filter { it.programs.isNotEmpty() } + computers.filter { it.needsInfinitary }

    /** Whether there is anything to show: a computer that can take an update lists a program. */
    val shown: Boolean get() = listed.any { !it.needsInfinitary }

    val offeredPrograms: Int get() = computers.sumOf { computer -> computer.programs.count { it.offered } }

    /** Whether any program anywhere waits for or runs its update, while the phone reads the list again every second. */
    val running: Boolean get() = computers.any { computer -> computer.programs.any { it.step == "waiting" || it.step == "updating" } }

    /** "Update 2 computers?": the computers with an update offered, or those listed once every update has run. */
    val title: String
        get() {
            val offering = computers.count { computer -> computer.programs.any { it.offered } }
            val listing = listed.count { !it.needsInfinitary }
            return PhoneMessages.`updateProgramsTitle`(`count` = maxOf(offering, listing))
        }

    /** The line under the title: how many updates, that they run, or that everything is up to date. */
    val subline: String
        get() = when {
            offeredPrograms > 0 -> PhoneMessages.`updateProgramsCount`(`count` = offeredPrograms)
            running -> PhoneMessages.`updateProgramsUpdating`()
            else -> PhoneMessages.`updateProgramsRowCurrent`()
        }

    /** The request Update sends: every computer that can take one and has an update offered; null when none has. */
    val request: JsonElement?
        get() {
            val asked = computers.filter { computer -> !computer.needsInfinitary && computer.programs.any { it.offered } }
            if (asked.isEmpty()) return null
            return JsonObject(mapOf("computers" to JsonArray(asked.map { computer ->
                JsonObject(mapOf("deviceId" to (computer.deviceId?.let { JsonPrimitive(it) } ?: JsonNull)))
            })))
        }

    /** Update is pressable while some offered program is not already waiting or updating. */
    val canUpdate: Boolean
        get() = request != null &&
            computers.any { computer -> computer.programs.any { it.offered && it.step != "updating" && it.step != "waiting" } }

    companion object {
        fun read(value: JsonElement): PhoneProgramUpdates = PhoneProgramUpdates(
            value["computers"].list.mapNotNull { computer ->
                val name = computer["name"].text ?: return@mapNotNull null
                Computer(
                    deviceId = computer["deviceId"].text,
                    name = name,
                    needsInfinitary = computer["needsInfinitary"].flag,
                    programs = computer["programs"].list.mapNotNull { row ->
                        Program(
                            program = row["program"].text ?: return@mapNotNull null,
                            name = row["name"].text ?: return@mapNotNull null,
                            version = row["version"].text,
                            newest = row["newest"].text,
                            minimum = row["minimum"].text,
                            offered = row["offered"].flag,
                            step = row["step"].text,
                            refused = row["refused"].text,
                            output = row["output"].text,
                        )
                    },
                )
            },
        )

        /** One program's line: its versions, as the desktop's `programLine` says them. */
        fun line(row: Program): String {
            val version = row.version ?: ""
            val installed = row.version
            return when {
                row.newest != null && installed != null && olderThan(installed, row.newest) ->
                    PhoneMessages.`updateProgramsNewer`(`name` = row.name, `newest` = row.newest, `version` = version)
                row.minimum != null && installed != null && olderThan(installed, row.minimum) ->
                    PhoneMessages.`updateProgramsBelow`(`minimum` = row.minimum, `name` = row.name, `version` = version)
                else -> PhoneMessages.`updateProgramsAt`(`name` = row.name, `version` = version)
            }
        }

        /** Where a program's update stands, as the desktop's `programStepWords` says it; null before one was asked. */
        fun step(row: Program): String? = when (row.step) {
            "waiting" -> PhoneMessages.`updateProgramsWaiting`()
            "updating" -> PhoneMessages.`updateProgramsUpdating`()
            "updated" ->
                if (row.newest != null && row.version != null && olderThan(row.version, row.newest)) {
                    PhoneMessages.`updateProgramsUnchanged`(`version` = row.version)
                } else {
                    PhoneMessages.`updateProgramsUpdated`(`version` = row.version ?: "")
                }
            "failed" -> when (row.refused) {
                "moved" -> PhoneMessages.`updateProgramsMoved`()
                "out-of-reach" -> PhoneMessages.`updateProgramsOutOfReach`()
                "needs-infinitary" -> PhoneMessages.`updateProgramsNeedsInfinitary`()
                else -> PhoneMessages.`updateProgramsFailed`()
            }
            else -> null
        }

        /** `olderThan` in src/shared/programUpdates.ts: x.y.z compared part by part. */
        internal fun olderThan(a: String, b: String): Boolean {
            val left = a.split(".").map { it.toIntOrNull() ?: 0 }
            val right = b.split(".").map { it.toIntOrNull() ?: 0 }
            for (index in 0 until 3) {
                val diff = (left.getOrNull(index) ?: 0) - (right.getOrNull(index) ?: 0)
                if (diff != 0) return diff < 0
            }
            return false
        }
    }
}
