package com.getinfinitary.app

import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.unit.dp
import com.getinfinitary.kit.PhoneMessages
import com.getinfinitary.kit.PhonePushChoice
import com.getinfinitary.kit.PhonePushPermission
import com.getinfinitary.kit.PhonePushes
import com.getinfinitary.kit.PhoneSession
import kotlinx.coroutines.launch

/** The one-sentence ask before Android's own question, shown once after joining a computer that takes alerts. */
@Composable
fun CardAlertAsk(pushes: PhonePushes, session: PhoneSession) {
    // The scope outlives the dialog: answer() hides it at once, then waits for Android's own question, and a scope
    // remembered inside the dialog would cancel that wait and never fetch the token.
    val scope = rememberCoroutineScope()
    val asking by pushes.asking.collectAsState()
    if (!asking) return
    val mac by session.mac.collectAsState()
    CardAlertAskDialog(mac.name) { turnOn -> scope.launch { pushes.answer(turnOn) } }
}

/** The ask itself, drawn from the computer's name alone, so a test reads its words and pictures it. */
@Composable
fun CardAlertAskDialog(computer: String, answer: (turnOn: Boolean) -> Unit) {
    val palette = LocalPalette.current
    AlertDialog(
        modifier = Modifier.semantics { testTagsAsResourceId = true }.testTag("push-ask"),
        onDismissRequest = { answer(false) },
        containerColor = palette.panel,
        title = { Text(PhoneMessages.`phonePushAskTitle`(), style = PhoneFonts.headline, color = palette.text) },
        text = {
            Text(
                PhoneMessages.`phonePushAskLineGoogle`(`computer` = computer),
                style = PhoneFonts.callout, color = palette.secondary, modifier = Modifier.testTag("push-ask-line"),
            )
        },
        dismissButton = { PhoneButton(PhoneMessages.`phonePushNotNow`(), tag = "push-not-now") { answer(false) } },
        confirmButton = { PhoneButton(PhoneMessages.`phonePushTurnOn`(), primary = true, tag = "push-turn-on") { answer(true) } },
    )
}

/** What Settings' Notifications offers beside its line: Turn on, Android's own settings for the app, or nothing. */
enum class CardAlertsChoice { TurnOn, OpenSettings, None }

/** Settings' Notifications for the shown computer, read from the phone's alerts and the computer's welcome. */
@Composable
fun CardAlertsSettings(pushes: PhonePushes, session: PhoneSession) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val permission by pushes.permission.collectAsState()
    val available by pushes.available.collectAsState()
    val takes by session.homeTakesPushes.collectAsState()
    val takesCards by pushes.takesCards.collectAsState()
    val chosen by pushes.choice.collectAsState()
    val mac by session.mac.collectAsState()
    val device = deviceName(context)
    // The computer's three choices of cards show while alerts are on and the computer takes the choice.
    val cards = chosen.takeIf { available && takes != false && permission == PhonePushPermission.On && takesCards }
    val (line, choice) = when {
        !available -> PhoneMessages.`phoneSettingsNotificationsNeedPlay`(`device` = device) to CardAlertsChoice.None
        takes == false -> PhoneMessages.`phoneSettingsNotificationsUpdate`(`computer` = mac.name) to CardAlertsChoice.None
        cards == PhonePushChoice.Off -> PhoneMessages.`phoneSettingsNotificationsChosenOff`(`computer` = mac.name, `device` = device) to CardAlertsChoice.OpenSettings
        cards == PhonePushChoice.Priority -> PhoneMessages.`phoneSettingsNotificationsPriority`(`computer` = mac.name, `device` = device) to CardAlertsChoice.OpenSettings
        permission == PhonePushPermission.On -> PhoneMessages.`phoneSettingsNotificationsOn`(`computer` = mac.name, `device` = device) to CardAlertsChoice.OpenSettings
        permission == PhonePushPermission.Off -> PhoneMessages.`phoneSettingsNotificationsOff`(`computer` = mac.name, `device` = device) to CardAlertsChoice.OpenSettings
        else -> PhoneMessages.`phoneSettingsNotificationsNotAsked`(`computer` = mac.name) to CardAlertsChoice.TurnOn
    }
    CardAlertsSection(line, choice, cards, pick = { scope.launch { pushes.choose(it) } }) {
        when (choice) {
            CardAlertsChoice.TurnOn -> scope.launch { pushes.turnOn() }
            CardAlertsChoice.OpenSettings -> openAlertSettings(context)
            CardAlertsChoice.None -> {}
        }
    }
}

/**
 * The section itself, drawn from its words alone, so the screen pictures draw each state. It sits on Settings' own
 * Notifications page, whose heading names it, so it draws no name of its own. `cards`, when set, is this phone's choice
 * of cards among the computer's three, in the computer's words (docs/phone-push.md, "Each phone's choice").
 */
@Composable
fun CardAlertsSection(
    line: String,
    choice: CardAlertsChoice,
    cards: PhonePushChoice? = null,
    pick: (PhonePushChoice) -> Unit = {},
    press: () -> Unit,
) {
    val palette = LocalPalette.current
    Column(
        Modifier.fillMaxWidth().padding(PhoneTheme.space3).testTag("push-section"),
        verticalArrangement = Arrangement.spacedBy(PhoneTheme.space2),
    ) {
        Text(line, style = PhoneFonts.caption, color = palette.secondary, modifier = Modifier.testTag("push-state"))
        if (cards != null) Rows(CARD_CHOICES) { (option, label) ->
            val on = option == cards
            Row(
                Modifier.fillMaxWidth().semantics { selected = on }
                    .clickable(role = Role.RadioButton) { if (!on) pick(option) }
                    .heightIn(min = 48.dp).padding(horizontal = PhoneTheme.space4, vertical = PhoneTheme.space3)
                    .testTag("push-cards-${option.wire}"),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(label(), style = PhoneFonts.body, color = palette.text, modifier = Modifier.weight(1f))
                Radio(on)
            }
        }
        when (choice) {
            CardAlertsChoice.TurnOn -> PhoneButton(PhoneMessages.`phonePushTurnOn`(), primary = true, tag = "push-settings-turn-on", onClick = press)
            CardAlertsChoice.OpenSettings -> PhoneButton(PhoneMessages.`phoneSettingsNotificationsOpen`(), tag = "push-open-settings", onClick = press)
            CardAlertsChoice.None -> {}
        }
    }
}

/** The computer's Notify me choices, in its order and words. */
private val CARD_CHOICES: List<Pair<PhonePushChoice, () -> String>> = listOf(
    PhonePushChoice.Priority to { PhoneMessages.`settingsGeneralNotifyPriority`() },
    PhonePushChoice.Every to { PhoneMessages.`settingsGeneralNotifyEvery`() },
    PhonePushChoice.Off to { PhoneMessages.`settingsGeneralNotifyOff`() },
)

/** Android's own notification settings for the app, where alerts turn off and on again. */
private fun openAlertSettings(context: Context) {
    val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
        .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    runCatching { context.startActivity(intent) }
}

/**
 * The phone by the name its owner sees in Settings, About phone, such as Pixel 9: a product name reads the same in
 * every language, as the iPhone's iPhone and iPad do. The maker's model stands in where none is set.
 */
internal fun deviceName(context: Context): String =
    Settings.Global.getString(context.contentResolver, Settings.Global.DEVICE_NAME)?.takeIf { it.isNotBlank() } ?: Build.MODEL
