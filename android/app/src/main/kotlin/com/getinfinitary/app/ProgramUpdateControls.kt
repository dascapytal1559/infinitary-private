package com.getinfinitary.app

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.getinfinitary.kit.PhoneMessages
import com.getinfinitary.kit.PhoneProgramUpdates
import com.getinfinitary.kit.PhoneReach
import com.getinfinitary.kit.PhoneSession
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** How often the list is read again while an update runs, and while none does. */
private const val RUNNING_POLL_MS = 1_000L
private const val IDLE_POLL_MS = 60_000L

/**
 * INF-623: the programs the crew runs, updated from the phone as from the desktop's notice, the iPhone's
 * `PhoneProgramUpdatesControls` (docs/android.md, "Updating the programs the crew runs"). Under the message box a line
 * counts the updates while any is offered or runs, and the computer's page in Settings always shows the row; Update on
 * either opens "Update N computers?" with the computers and their programs, whose own Update runs each program's
 * updater on its computer and shows each step as it moves.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ProgramUpdateControls(session: PhoneSession, row: Boolean = false) {
    val palette = LocalPalette.current
    val updates by session.programUpdates.collectAsState()
    val reach by session.reach.collectAsState()
    var open by remember { mutableStateOf(false) }
    // Reach is read first: `homeProgramUpdates` is a plain field the welcome sets before reach turns In reach, so
    // reading it first while still false would skip `reach` and leave this screen never recomposed to read the list.
    val reads = reach == PhoneReach.InReach && session.homeProgramUpdates

    // Keyed on running too, as the desktop's reading is, so Update's answer that starts the updates restarts the loop at
    // once instead of waiting out the minute's delay before the steps move.
    LaunchedEffect(reads, updates?.running == true) {
        while (reads) {
            runCatching { session.readProgramUpdates() }.exceptionOrNull()?.let { if (it is CancellationException) throw it }
            delay(if (session.programUpdates.value?.running == true) RUNNING_POLL_MS else IDLE_POLL_MS)
        }
    }

    val shown = updates
    if (row) {
        Column(verticalArrangement = Arrangement.spacedBy(PhoneTheme.space2)) {
            Text(PhoneMessages.`updateProgramsRowTitle`(), style = PhoneFonts.headline, color = palette.text, modifier = Modifier.semantics { heading() })
            val status = when {
                shown == null -> ""
                shown.shown -> shown.subline
                shown.computers.any { it.programs.isNotEmpty() } -> PhoneMessages.`updateProgramsRowCurrent`()
                else -> PhoneMessages.`updateProgramsRowNone`()
            }
            Text(status, style = PhoneFonts.callout, color = palette.secondary, modifier = Modifier.testTag("program-updates-status"))
            if (shown?.shown == true) {
                FlowRow {
                    PhoneButton(PhoneMessages.`updateProgramsUpdate`(), primary = true, tag = "program-updates-open") { open = true }
                }
            }
        }
    } else if (shown != null && (shown.offeredPrograms > 0 || shown.running)) {
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(PhoneTheme.space2)) {
            Text(
                if (shown.offeredPrograms > 0) PhoneMessages.`updateProgramsAvailable`(`count` = shown.offeredPrograms) else shown.subline,
                style = PhoneFonts.caption, color = palette.secondary, textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().testTag("program-updates-line"),
            )
            PhoneButton(PhoneMessages.`updateProgramsUpdate`(), tag = "program-updates-open") { open = true }
        }
    }

    if (open) ProgramUpdatesDialog(session) { open = false }
}

/**
 * "Update N computers?": the count, a row per computer with its programs' versions and steps, a computer too old to say
 * which it runs asking for Infinitary there first, then Not now and Update. It stays open while the updates run.
 */
@Composable
private fun ProgramUpdatesDialog(session: PhoneSession, close: () -> Unit) {
    val palette = LocalPalette.current
    val scope = rememberCoroutineScope()
    val updates by session.programUpdates.collectAsState()
    var busy by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    val shown = updates ?: return

    AlertDialog(
        modifier = Modifier.semantics { testTagsAsResourceId = true },
        onDismissRequest = close,
        containerColor = palette.panel,
        title = {
            Column(verticalArrangement = Arrangement.spacedBy(PhoneTheme.space2 / 2)) {
                Text(shown.title, style = PhoneFonts.headline, color = palette.text, modifier = Modifier.semantics { heading() }.testTag("program-updates-title"))
                Text(shown.subline, style = PhoneFonts.callout, color = palette.secondary)
            }
        },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                shown.listed.forEach { computer ->
                    ProgramComputerRow(computer)
                    HorizontalDivider(thickness = 1.dp, color = palette.line)
                }
                problem?.let {
                    Text(it, style = PhoneFonts.caption, color = palette.warning, modifier = Modifier.padding(top = PhoneTheme.space2).testTag("program-updates-problem"))
                }
            }
        },
        dismissButton = { PhoneButton(PhoneMessages.`updateProgramsNotNow`(), tag = "program-updates-not-now", onClick = close) },
        confirmButton = {
            PhoneButton(
                if (shown.running && !shown.canUpdate) PhoneMessages.`updateProgramsUpdating`() else PhoneMessages.`updateProgramsUpdate`(),
                primary = true, enabled = !busy && shown.canUpdate, tag = "program-updates-update",
            ) {
                busy = true
                problem = null
                scope.launch {
                    try { session.updatePrograms() } catch (error: CancellationException) { throw error } catch (error: Exception) { problem = error.message }
                    busy = false
                }
            }
        },
    )
}

@Composable
private fun ProgramComputerRow(computer: PhoneProgramUpdates.Computer) {
    val palette = LocalPalette.current
    Column(
        Modifier.fillMaxWidth().padding(vertical = PhoneTheme.space2).testTag("program-computer-${computer.deviceId ?: "home"}"),
        verticalArrangement = Arrangement.spacedBy(PhoneTheme.space2),
    ) {
        Text(computer.name, style = PhoneFonts.callout.copy(fontWeight = FontWeight.Medium), color = palette.text)
        if (computer.needsInfinitary) {
            Text(PhoneMessages.`updateProgramsNeedsInfinitary`(), style = PhoneFonts.callout, color = palette.secondary)
        }
        computer.programs.forEach { program ->
            Column(
                Modifier.semantics(mergeDescendants = true) {}.testTag("program-update-${program.program}"),
                verticalArrangement = Arrangement.spacedBy(PhoneTheme.space2 / 2),
            ) {
                Text(PhoneProgramUpdates.line(program), style = PhoneFonts.mono, color = palette.text)
                PhoneProgramUpdates.step(program)?.let {
                    Text(it, style = PhoneFonts.caption, color = if (program.step == "failed") palette.warning else palette.secondary)
                }
                val output = program.output
                if (program.step == "failed" && !output.isNullOrEmpty()) {
                    Text(output, style = PhoneFonts.micro, color = palette.muted, maxLines = 6)
                }
            }
        }
    }
}
