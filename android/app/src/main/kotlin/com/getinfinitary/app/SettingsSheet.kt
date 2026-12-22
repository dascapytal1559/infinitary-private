package com.getinfinitary.app

import com.getinfinitary.kit.PhoneProjectLabels
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.selectable
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.key
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.key.isShiftPressed
import androidx.compose.ui.input.key.isAltPressed
import androidx.compose.ui.input.key.isMetaPressed
import androidx.compose.ui.input.key.isCtrlPressed
import androidx.compose.ui.input.key.KeyEvent
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.scrollBy
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.getinfinitary.kit.PhoneChoice
import com.getinfinitary.kit.PhoneContract
import com.getinfinitary.kit.PhoneCrewGrouping
import com.getinfinitary.kit.PhoneLook as LookChoice
import com.getinfinitary.kit.PhoneFormats
import com.getinfinitary.kit.PhoneGoogle
import com.getinfinitary.kit.PhoneMessages
import com.getinfinitary.kit.PhoneOwnTheme
import com.getinfinitary.kit.PhoneThemePicks
import com.getinfinitary.kit.PhonePushPermission
import com.getinfinitary.kit.PhoneReach
import com.getinfinitary.kit.PhoneSecrets
import com.getinfinitary.kit.PhoneSession
import com.getinfinitary.kit.PhoneAutomationPage
import com.getinfinitary.kit.PhoneIntelligencePage
import com.getinfinitary.kit.PhoneProjectsPage
import com.getinfinitary.kit.PhoneRulePage
import com.getinfinitary.kit.PhoneRunbooksPage
import com.getinfinitary.kit.PhoneSettings
import com.getinfinitary.kit.PhoneSettingsPlace
import com.getinfinitary.kit.PhoneUsagePage
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.draw.alpha
import com.getinfinitary.kit.PhoneFeaturePage
import com.getinfinitary.kit.PhoneFeaturesPage
import com.getinfinitary.kit.PhonePanelWords
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private enum class SettingsPage(val section: PhoneSettings.Section? = null) {
    List, Computer, Integrations, Notifications, Appearance, Approvals, About,
    Projects(PhoneSettings.Section.Projects),
    Intelligence(PhoneSettings.Section.Intelligence),
    Runbooks(PhoneSettings.Section.Runbooks),
    Usage(PhoneSettings.Section.Usage),
    Automation(PhoneSettings.Section.Automation),
    /** The Knowledge panel's browser card, which the computer's Knowledge panel serves rather than the Settings script. */
    Knowledge,
    Features(PhoneSettings.Section.Features),
    ;

    /** How often the open page reads again on its own, as often as the computer's own page does; null reads only on a change. */
    val readsEvery: Long?
        get() = when (this) {
            Intelligence -> 10_000
            Automation -> 30_000
            else -> null
        }
}

/** What opens over one of the computer's pages: one automation, its review before it turns on, or one project. */
private sealed interface SettingsDetail : java.io.Serializable {
    val id: String

    data class Rule(override val id: String) : SettingsDetail
    data class Review(override val id: String) : SettingsDetail
    data class Project(override val id: String) : SettingsDetail
    data class Feature(override val id: String) : SettingsDetail
}

/**
 * Settings, the iPhone's `PhoneSettingsSheet`: a switch at the top shows one side at a time (INF-14041, the captain's
 * picks). First mate holds the computer's row, whose page is Your computer (Leave and Forget, what this phone may do,
 * the computer's own update and Tailscale in this app), the computer's own Projects, Intelligence, Runbooks, Usage and
 * Automation pages in its own words (`SettingsPages.kt`), the fork's Knowledge and Features, each marked Fork, and
 * Integrations (Google's sign-in on the computer). This phone
 * holds Notifications, Appearance (this phone's own crew grouping, theme, text size, language), Secrets approvals while
 * the computer offers them, and About: the version and the privacy policy. A page opens over the list and back, Escape
 * or its Back returns to it.
 */
@Composable
fun SettingsSheet(
    home: PhoneHome, session: PhoneSession, appearance: PhoneAppearance?, google: PhoneGoogle?, frosted: Boolean,
    /**
     * Where a panel opened Settings: About, Your computer, Appearance or Integrations opens while its row shows, one of
     * the computer's own pages once it is read, with the rule or project its item names, or Knowledge while the computer
     * serves its browser; otherwise the list.
     */
    opening: PhoneSettingsPlace? = null,
    /** The workspace's panels, whose Knowledge browser the Knowledge page draws; none on the sample. */
    panels: PanelsModel? = null,
    /** A feature's Ask about this: its words start the message on Home, unsent, and Settings closes so the box shows. */
    onAsk: (String) -> Unit = {},
    onClose: () -> Unit,
) {
    val palette = LocalPalette.current
    val mac by session.mac.collectAsState()
    val reach by session.reach.collectAsState()
    val overTailscale by session.overTailscale.collectAsState()
    val googleState = google?.state?.collectAsState()?.value
    val secrets = LocalSecrets.current
    val approvalsAnswer = secrets?.approvals?.collectAsState()?.value
    val approves = secrets != null && secrets.standing != PhoneSecrets.Standing.Unavailable
    var page by rememberSaveable {
        mutableStateOf(
            when {
                opening?.section == PhoneSettingsPlace.Section.Appearance && appearance != null -> SettingsPage.Appearance
                opening?.section == PhoneSettingsPlace.Section.Integrations && googleState?.read == true -> SettingsPage.Integrations
                opening?.section == PhoneSettingsPlace.Section.About -> SettingsPage.About
                opening?.section == PhoneSettingsPlace.Section.Computer -> SettingsPage.Computer
                opening?.section == PhoneSettingsPlace.Section.Knowledge && panels?.knowledge != null -> SettingsPage.Knowledge
                else -> SettingsPage.entries.firstOrNull { it.section != null && it.section.name == opening?.section?.name } ?: SettingsPage.List
            },
        )
    }
    // The side the list shows; a page opened on the other side, such as by a panel, shows its own side on Back.
    var phoneSide by rememberSaveable { mutableStateOf(page.onPhoneSide) }
    val context = LocalContext.current
    // The window's strings name the language the person picked; a window made again after they pick another words the
    // next page in it.
    remember(context) { SettingsScript.shared(context) }
    val settings = remember(session) { home.settings(session) }
    var path by rememberSaveable { mutableStateOf(listOf<SettingsDetail>()) }
    val detail = path.lastOrNull()
    val settingsRead = settings?.read?.collectAsState()?.value == true
    val pages = SettingsPages(
        settings?.projects?.collectAsState()?.value, settings?.intelligence?.collectAsState()?.value,
        settings?.runbooks?.collectAsState()?.value, settings?.usage?.collectAsState()?.value,
        settings?.automation?.collectAsState()?.value, settings?.features?.collectAsState()?.value,
    )
    val rule = settings?.rule?.collectAsState()?.value
    val feature = settings?.feature?.collectAsState()?.value
    val knowledge = panels?.knowledge
    val changesOff by session.changesOff.collectAsState()
    val settingsRevision by session.settingsRevision.collectAsState()
    val board by session.taskBoard.collectAsState()
    // Knowledge needs no reading of the script's, but waits for the others so the rows show together.
    fun shown(of: SettingsPage) =
        if (of == SettingsPage.Knowledge) (settings == null || settingsRead) && knowledge != null else settingsRead && pages.of(of) != null
    val back = {
        settings?.clearProblem()
        if (path.isNotEmpty()) path = path.dropLast(1) else { phoneSide = page.onPhoneSide; page = SettingsPage.List }
        if (path.none { it is SettingsDetail.Rule || it is SettingsDetail.Review }) settings?.closeRule()
        if (path.none { it is SettingsDetail.Feature }) settings?.closeFeature()
    }
    val scope = rememberCoroutineScope()
    fun openPage(to: SettingsPage) { settings?.clearProblem(); path = emptyList(); settings?.closeRule(); settings?.closeFeature(); page = to }
    fun open(to: SettingsDetail, over: Boolean = false) {
        settings?.clearProblem()
        if (to is SettingsDetail.Project || over) { path = if (over) path + to else listOf(to); return }
        if (to is SettingsDetail.Feature) {
            val from = page
            scope.launch {
                val shown = settings ?: return@launch
                shown.openFeature(to.id)
                if (page == from && path.isEmpty() && shown.feature.value?.id == to.id) path = listOf(to)
            }
            return
        }
        // A rule's page opens once its reading is drawn: the sheet takes the height of what it shows, and an empty page
        // for a moment would leave it sitting low once the page fills in.
        val from = page
        scope.launch {
            val shown = settings ?: return@launch
            shown.openRule(to.id)
            if (page == from && path.isEmpty() && shown.rule.value?.id == to.id) path = listOf(to)
        }
    }
    // Turning a draft on drops its review from the reading, which leaves the review page's own scope, so the sheet's scope waits for the answer.
    fun turnOn(id: String) {
        scope.launch { if (settings?.turnOn() == true && path.lastOrNull() == SettingsDetail.Review(id)) back() }
    }
    // A panel's item opens its rule's or project's page over the section it opened, once, not again in a window made anew,
    // and only after reading that section afresh: a rule's page builds from the rules Automation's reading saved, and a
    // reading kept from an earlier open may predate the rule the panel shows.
    var itemOpened by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        val section = page.section
        if (itemOpened || section == null || opening?.detail == null) return@LaunchedEffect
        settings?.refresh(section)
        itemOpened = true
        // A person who left the section while it read has gone elsewhere on purpose.
        if (page.section != section || path.isNotEmpty()) return@LaunchedEffect
        when (val item = opening.detail) {
            is PhoneSettingsPlace.Detail.Rule -> open(SettingsDetail.Rule(item.id))
            is PhoneSettingsPlace.Detail.Project -> open(SettingsDetail.Project(item.id))
            // Knowledge's item went to its browser as the link asked (`PanelsModel.knowledgePlace`).
            is PhoneSettingsPlace.Detail.Knowledge, null -> {}
        }
    }
    // Integrations shows once the computer answered its connections; one that cannot hides it.
    LaunchedEffect(google, reach) { if (reach == PhoneReach.InReach) google?.refresh() }
    // A page the computer stopped answering leaves for the list.
    LaunchedEffect(googleState?.read) { if (page == SettingsPage.Integrations && googleState?.read != true) page = SettingsPage.List }
    // Secrets approvals leaves for the list once the computer stops offering them or a read of them fails. A window made
    // anew waits for its first answer: until then the approvals read nothing, as after a failed read.
    var approvalsSeen by remember { mutableStateOf(false) }
    LaunchedEffect(approves, approvalsAnswer) {
        if (approves) approvalsSeen = true
        else if (page == SettingsPage.Approvals && (approvalsSeen || approvalsAnswer != null)) { phoneSide = true; page = SettingsPage.List }
    }
    LaunchedEffect(page, settingsRead, pages) {
        if (page.section != null && settingsRead && pages.of(page) == null) {
            path = emptyList(); settings?.closeRule(); settings?.closeFeature(); page = SettingsPage.List
        }
    }
    // Knowledge leaves for the list once the computer stops serving its browser; a window made again keeps it until the
    // panels are read, as it keeps the Panels tab.
    val knowledgeGone = panels == null || (panels.settled && knowledge == null)
    LaunchedEffect(page, knowledgeGone) { if (page == SettingsPage.Knowledge && knowledgeGone) page = SettingsPage.List }
    // A feature the computer's list no longer names shows Features' list.
    val featureGone = detail is SettingsDetail.Feature && feature?.id != detail.id
    LaunchedEffect(featureGone) { if (featureGone) { path = emptyList(); settings?.closeFeature() } }
    // A project the Projects reading does not hold, one removed on the computer or a panel's item naming another, shows
    // Projects' list, as the iPhone's does.
    val projectGone = (detail as? SettingsDetail.Project)?.let { open -> pages.projects?.projects?.none { it.id == open.id } } == true
    LaunchedEffect(projectGone) { if (projectGone) path = emptyList() }
    // Reads what the open page shows: at once as it opens, once after a burst of changes settles, and again as often
    // as the computer's own page does; the list reads every page for its one-line summaries. It reads again as the
    // computer comes into reach and on what the computer says changed, and Usage on new work too; out of reach each
    // page keeps its last reading.
    val followed = remember { mutableStateOf<Pair<SettingsPage, SettingsDetail?>?>(null) }
    LaunchedEffect(settings, page, detail, reach, settingsRevision, if (page == SettingsPage.Usage) board?.seq else null) {
        if (settings == null || reach != PhoneReach.InReach) return@LaunchedEffect
        val place = page to detail
        if (followed.value == place) delay(400)
        followed.value = place
        val section = page.section
        if (page == SettingsPage.List) { settings.refresh(); return@LaunchedEffect }
        if (section == null) return@LaunchedEffect
        settings.refresh(section)
        val wait = page.readsEvery ?: return@LaunchedEffect
        while (true) {
            delay(wait)
            settings.refresh(section)
        }
    }

    val firstRow = remember { FocusRequester() }
    val focusManager = LocalFocusManager.current
    // Ctrl+[ presses Back and Ctrl+, opens the list from any page, as Command-[ and Command-Comma do in the iPhone's sheet.
    // On the list the up and down arrows move among its rows, starting on the first of the side shown, Your computer on
    // First mate's; the list holds no field, so no arrow a field needs is taken.
    // On Knowledge, Back first takes the browser from a rule back to its list where it shows one in place of the list, as
    // its own Back does, and Escape is the browser's to use first, as it is in the computer's Settings.
    val knowledgeBack = {
        val browser = panels?.knowledgePage
        if (page == SettingsPage.Knowledge && browser != null && panels.knowledgePlace.open) browser.escape() else back()
    }
    val escape = {
        val browser = panels?.knowledgePage
        if (page == SettingsPage.Knowledge && browser != null) browser.escape() else back()
    }
    val keys = { event: KeyEvent, itself: Boolean ->
        when {
            PhoneKeyCommand.Back.matches(event) -> (page != SettingsPage.List).also { if (it) knowledgeBack() }
            PhoneKeyCommand.Settings.matches(event) -> { openPage(SettingsPage.List); true }
            page == SettingsPage.List && (event.key == Key.DirectionDown || event.key == Key.DirectionUp) && !event.isCtrlPressed &&
                !event.isMetaPressed && !event.isAltPressed && !event.isShiftPressed -> when {
                itself -> runCatching { firstRow.requestFocus() }.isSuccess
                else -> focusManager.moveFocus(if (event.key == Key.DirectionDown) FocusDirection.Down else FocusDirection.Up)
            }
            else -> false
        }
    }
    PhoneSheet(frosted, onClose = { if (page == SettingsPage.List) onClose() else escape() }, tall = true, onKey = keys) {
        BackHandler(enabled = page != SettingsPage.List, onBack = knowledgeBack)
        if (page == SettingsPage.Knowledge && panels != null) {
            // The browser scrolls itself and takes the sheet's whole height, as it takes the computer's whole Settings pane.
            Column(
                Modifier.fillMaxSize().padding(horizontal = PhoneTheme.space4).padding(bottom = PhoneTheme.space3).testTag("settings-sheet"),
                verticalArrangement = Arrangement.spacedBy(PhoneTheme.space3),
            ) {
                SettingsBack(back)
                Heading(SettingsPage.Knowledge.title)
                KnowledgePage(panels, escaped = back, modifier = Modifier.weight(1f))
            }
            return@PhoneSheet
        }
        // Each page opens at its top, whatever the page it came from was scrolled to.
        val scroll = key(page, path.size) { rememberScrollState() }
        Column(
            // A scroll by TalkBack or another accessibility service moves only the page: through the sheet's nested
            // scrolling, what a scroll up past the top could not use would drag the sheet down and leave it there, even
            // off the screen.
            Modifier.fillMaxWidth()
                .semantics { scrollBy { _, y -> scope.launch { scroll.scrollBy(y) }; true } }
                .verticalScroll(scroll)
                .padding(horizontal = PhoneTheme.space4)
                .padding(bottom = PhoneTheme.space5).testTag("settings-sheet"),
            verticalArrangement = Arrangement.spacedBy(PhoneTheme.space3),
        ) {
            if (page != SettingsPage.List) SettingsBack(back)
            when (page) {
                SettingsPage.List -> {
                    Heading(PhoneMessages.`phoneCommonSettings`())
                    SideSwitch(phoneSide) { phoneSide = it }
                    if (!phoneSide) {
                        val kept by home.kept.collectAsState()
                        val others = if (session.isSample) 0 else kept.others.count { it.pin != mac.pin }
                        val reachLine = if (session.isSample) PhoneMessages.`phoneSampleReach`() else reachWords(reach, overTailscale)
                        Group {
                            SettingsRow(
                                mac.name,
                                if (others == 0) reachLine else PhoneMessages.`phoneSettingsMoreComputers`(`count` = others, `reach` = reachLine),
                                PhoneIcons.computer, "settings-computer", focus = firstRow,
                            ) { page = SettingsPage.Computer }
                            for (section in SettingsPage.entries.filter { (it.section != null || it == SettingsPage.Knowledge) && shown(it) }) {
                                val summary = if (section == SettingsPage.Knowledge) PhoneMessages.`phoneSettingsKnowledgeSummary`()
                                else pages.of(section)?.summary.orEmpty()
                                SettingsRow(
                                    section.title, summary, null, "settings-${section.name.lowercase()}",
                                    mark = if (section.fork) PhoneMessages.`settingsForkBadge`() else null,
                                ) { openPage(section) }
                            }
                            if (googleState?.read == true) {
                                SettingsRow(
                                    PhoneMessages.`phoneSettingsIntegrations`(),
                                    PhoneMessages.`phoneSettingsGoogleSummary`(
                                        `account` = googleState.rows.takeIf { it.isNotEmpty() }
                                            ?.let { rows -> PhoneFormats.list(rows.map { it.account ?: PhoneMessages.`phoneSettingsGoogleSignedIn`() }) }
                                            ?: PhoneMessages.`phoneSettingsGoogleSignedOut`(),
                                    ),
                                    null, "settings-integrations",
                                ) { page = SettingsPage.Integrations }
                            }
                        }
                    } else {
                        val look = appearance?.look?.collectAsState()?.value ?: LookChoice.Device
                        val ownThemes = appearance?.ownThemes?.collectAsState()?.value.orEmpty()
                        val pushes = home.pushes
                        // The sample asks for no notifications.
                        val notifies = pushes != null && !session.isSample
                        Group {
                            if (pushes != null && notifies) {
                                SettingsRow(PhoneMessages.`phoneSettingsNotifications`(), notificationsState(pushes, session), null, "settings-notifications", focus = firstRow) {
                                    page = SettingsPage.Notifications
                                }
                            }
                            if (appearance != null) {
                                SettingsRow(
                                    PhoneMessages.`phoneSettingsAppearance`(),
                                    PhoneMessages.`phoneSettingsThemeSummary`(`theme` = lookWords(look, ownThemes)),
                                    null, "settings-appearance", focus = firstRow.takeIf { !notifies },
                                ) { page = SettingsPage.Appearance }
                            }
                            if (secrets != null && approves) {
                                SettingsRow(PhoneMessages.`phoneSettingsSecretsApprovals`(), approvalsState(secrets, mac.name), null, "settings-approvals",
                                    focus = firstRow.takeIf { !notifies && appearance == null },
                                ) {
                                    page = SettingsPage.Approvals
                                }
                            }
                            SettingsRow(
                                PhoneMessages.`phoneSettingsAbout`(), PhoneMessages.`phoneSettingsVersion`(`version` = appVersion(LocalContext.current)),
                                null, "settings-about", focus = firstRow.takeIf { !notifies && appearance == null && !(secrets != null && approves) },
                            ) { page = SettingsPage.About }
                        }
                    }
                }
                SettingsPage.Computer -> {
                    Heading(PhoneMessages.`phoneComputerTitle`())
                    // A switch or Add another closes Settings and takes this computer's place off screen in the same
                    // frame, so the place keeps this page unless it goes back to the list first; Settings would
                    // otherwise open on Your computer the next time this computer shows.
                    ComputerPanel(home, session) { page = SettingsPage.List; onClose() }
                }
                SettingsPage.Integrations -> if (google != null) {
                    Heading(PhoneMessages.`phoneSettingsIntegrations`())
                    GoogleSection(session, google)
                }
                SettingsPage.Notifications -> home.pushes?.let { pushes ->
                    Heading(PhoneMessages.`phoneSettingsNotifications`())
                    Group { CardAlertsSettings(pushes, session) }
                }
                SettingsPage.Approvals -> if (secrets != null && approves) {
                    Heading(PhoneMessages.`phoneSettingsSecretsApprovals`())
                    ApprovalsSection(session, secrets)
                }
                SettingsPage.About -> {
                    Heading(PhoneMessages.`phoneSettingsAbout`())
                    Text("Infinitary", style = PhoneFonts.headline, color = palette.text)
                    Text(
                        PhoneMessages.`phoneSettingsVersion`(`version` = appVersion(LocalContext.current)),
                        style = PhoneFonts.callout, color = palette.secondary, modifier = Modifier.testTag("settings-version"),
                    )
                    Group { PrivacyPolicyLink() }
                }
                SettingsPage.Appearance -> if (appearance != null) {
                    Heading(PhoneMessages.`phoneSettingsAppearance`())
                    AppearancePage(session, appearance, mac.name)
                }
                else -> if (settings != null) {
                    ComputerSettingsPage(
                        page, detail, pages, rule, settings, changes = changesOff == null, open = { to, over -> open(to, over) },
                        turnOn = { turnOn(it) }, back = back,
                        fork = ForkFeatures(feature, ask = onAsk),
                    )
                }
            }
        }
    }
}

@Composable
private fun AppearancePage(session: PhoneSession, appearance: PhoneAppearance, computer: String) {
    val palette = LocalPalette.current
    val context = LocalContext.current
    val device = deviceName(context)

    CrewGrouping(session, appearance, device)
    Text(PhoneMessages.`phoneSettingsTheme`(), style = PhoneFonts.headline, color = palette.text)
    ThemeFollow(appearance)
    ThemeTiles(appearance)
    Text(PhoneMessages.`phoneSettingsThemeScope`(`computer` = computer, `device` = device), style = PhoneFonts.caption, color = palette.secondary)

    Spacer(Modifier.height(PhoneTheme.space2))
    Text(PhoneMessages.`phoneSettingsTextSize`(), style = PhoneFonts.headline, color = palette.text)
    Text(
        PhoneMessages.`phoneSettingsTextSizeScopeAndroid`(), style = PhoneFonts.callout, color = palette.secondary,
        modifier = Modifier.testTag("settings-text-size"),
    )

    Spacer(Modifier.height(PhoneTheme.space2))
    Text(PhoneMessages.`settingsLanguage`(), style = PhoneFonts.headline, color = palette.text)
    // Android 13 gave each app its own language, on the app's page in Settings; earlier versions use the phone's.
    val ownLanguage = Build.VERSION.SDK_INT >= 33
    Text(
        if (ownLanguage) PhoneMessages.`phoneSettingsLanguageScope`(`computer` = computer, `device` = device)
        else PhoneMessages.`phoneSettingsLanguageFollowsAndroid`(`computer` = computer),
        style = PhoneFonts.callout, color = palette.secondary,
    )
    // The language Android picked the app's words from, which each language's strings.xml names; a phone language the
    // catalog lacks reads English, as the app then speaks it (docs/android-build.md, "Words").
    val language = PhoneFormats.languageName(context.getString(R.string.catalog_language))
    Group {
        SettingsRow(language, PhoneMessages.`phoneSettingsLanguageOpen`(), icon = null, tag = "settings-language") {
            val intent = if (ownLanguage) {
                Intent(Settings.ACTION_APP_LOCALE_SETTINGS, Uri.fromParts("package", context.packageName, null))
            } else Intent(Settings.ACTION_LOCALE_SETTINGS)
            try {
                context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            } catch (_: ActivityNotFoundException) {
                context.startActivity(Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
        }
    }
    SwipeToDecide(appearance, device)
    LocalFoldPrefs.current?.let { FoldSplit(it); StylusTop(it) }
}

/**
 * Move the message box for a stylus, this device's own switch (docs/android.md, "The message box and the Conversation"),
 * as the iPad's for Apple Pencil: on from the start, shown once the device has seen a stylus, and saved beside Theme,
 * never sent to the computer. Off, the message box stays at the foot whatever the stylus does.
 */
@Composable
private fun StylusTop(prefs: PhoneFoldPrefs) {
    val palette = LocalPalette.current
    val seen by prefs.stylusSeen.collectAsState()
    val top by prefs.stylusTop.collectAsState()
    if (!seen) return
    val words = PhoneMessages.`phoneSettingsStylusTop`()
    Spacer(Modifier.height(PhoneTheme.space2))
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(words, style = PhoneFonts.headline, color = palette.text, modifier = Modifier.weight(1f))
        Switch(
            checked = top,
            onCheckedChange = prefs::stylusTop,
            colors = SwitchDefaults.colors(
                checkedThumbColor = palette.onAccent, checkedTrackColor = palette.accent,
                uncheckedThumbColor = palette.secondary, uncheckedTrackColor = palette.panel, uncheckedBorderColor = palette.lineStrong,
            ),
            modifier = Modifier.testTag("phone-stylus-top").semantics { contentDescription = words },
        )
    }
    Text(PhoneMessages.`phoneSettingsStylusTopScope`(), style = PhoneFonts.callout, color = palette.secondary)
}

/**
 * Swipe to decide, the iPhone's switch under Appearance (docs/android.md, "Swipe to decide"): off by default and kept on
 * this phone alone, never sent to the computer. The whole row turns it, so a tap or Enter on its words does as the switch.
 */
@Composable
private fun SwipeToDecide(appearance: PhoneAppearance, device: String) {
    val palette = LocalPalette.current
    val on by appearance.swipeToDecide.collectAsState()
    val words = PhoneMessages.`phoneSettingsSwipeToDecide`()
    Spacer(Modifier.height(PhoneTheme.space2))
    Column(verticalArrangement = Arrangement.spacedBy(PhoneTheme.space2)) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 48.dp)
                .toggleable(value = on, role = Role.Switch, onValueChange = appearance::swipeToDecide)
                .testTag("phone-swipe-to-decide"),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(words, style = PhoneFonts.headline, color = palette.text, modifier = Modifier.weight(1f))
            Switch(
                checked = on, onCheckedChange = null,
                colors = SwitchDefaults.colors(
                    checkedThumbColor = palette.onAccent, checkedTrackColor = palette.accent,
                    uncheckedThumbColor = palette.secondary, uncheckedTrackColor = palette.panel, uncheckedBorderColor = palette.lineStrong,
                ),
            )
        }
        Text(PhoneMessages.`phoneSettingsSwipeToDecideScope`(`device` = device), style = PhoneFonts.callout, color = palette.secondary)
    }
}

/**
 * Split at the fold, this device's own switch (docs/android.md, "Tablets and foldables"): on from the start, shown once the
 * device has shown a fold, and saved beside Theme, never sent to the computer. Off, the layout heeds no fold, so an open
 * foldable lays out as a tablet does.
 */
@Composable
private fun FoldSplit(prefs: PhoneFoldPrefs) {
    val palette = LocalPalette.current
    val seen by prefs.seen.collectAsState()
    val split by prefs.split.collectAsState()
    if (!seen) return
    val words = PhoneMessages.`phoneSettingsFoldSplit`()
    Spacer(Modifier.height(PhoneTheme.space2))
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(words, style = PhoneFonts.headline, color = palette.text, modifier = Modifier.weight(1f))
        Switch(
            checked = split,
            onCheckedChange = prefs::split,
            colors = SwitchDefaults.colors(
                checkedThumbColor = palette.onAccent, checkedTrackColor = palette.accent,
                uncheckedThumbColor = palette.secondary, uncheckedTrackColor = palette.panel, uncheckedBorderColor = palette.lineStrong,
            ),
            modifier = Modifier.testTag("phone-fold-split").semantics { contentDescription = words },
        )
    }
    Text(PhoneMessages.`phoneSettingsFoldSplitScopeAndroid`(), style = PhoneFonts.callout, color = palette.secondary)
}

/**
 * Group crew animation is this phone's own choice (docs/android.md, "Grouping the crew"), shown where the computer shows
 * its own, ahead of Theme: once the computer answers its grouping and two projects of the person's own are on its
 * board, or a second computer runs work, or the choice is other than By computer. A pick is kept on this phone alone.
 */
@Composable
private fun CrewGrouping(session: PhoneSession, appearance: PhoneAppearance, device: String) {
    val palette = LocalPalette.current
    val groups by session.homeGroupsCrew.collectAsState()
    val heard by session.crewGrouping.collectAsState()
    val saved by appearance.crewGrouping.collectAsState()
    val board by session.taskBoard.collectAsState()
    val computers by session.computers.collectAsState()
    val grouping = PhoneCrewGrouping.drawn(saved, heard, groups)
    val own = board?.projects.orEmpty().count { project -> project.archived != true && project.repo?.let { it.kind != "personal" } == true }
    if (!groups || (grouping == "computer" && computers.isEmpty() && own < 2)) return
    val choices = listOf(
        PhoneChoice("computer", PhoneMessages.`settingsAppearanceCrewGroupingComputer`()),
        PhoneChoice("project", PhoneMessages.`settingsAppearanceCrewGroupingProject`()),
        PhoneChoice("none", PhoneMessages.`settingsAppearanceCrewGroupingNone`()),
    )
    Column(verticalArrangement = Arrangement.spacedBy(PhoneTheme.space2)) {
        Text(PhoneMessages.`phoneSettingsCrewGrouping`(), style = PhoneFonts.headline, color = palette.text)
        Pills(choices, grouping, tag = "phone-crew-grouping", choose = appearance::crewGrouping)
        Text(PhoneMessages.`phoneSettingsCrewGroupingScope`(`device` = device), style = PhoneFonts.callout, color = palette.secondary)
    }
    Spacer(Modifier.height(PhoneTheme.space2))
    ProjectLabelsChoice(appearance)
}

/**
 * Project labels is this phone's own choice (`PhoneProjectLabels`), shown with the grouping switch and kept while grouping
 * is off.
 */
@Composable
private fun ProjectLabelsChoice(appearance: PhoneAppearance) {
    val palette = LocalPalette.current
    val chosen by appearance.projectLabels.collectAsState()
    val device = deviceName(LocalContext.current)
    Column(verticalArrangement = Arrangement.spacedBy(PhoneTheme.space2)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(PhoneTheme.space2)) {
            Text(PhoneMessages.`phoneSettingsProjectLabels`(), style = PhoneFonts.headline, color = palette.text)
            PhoneMark(PhoneMessages.`settingsForkBadge`(), tag = "phone-project-labels-fork")
        }
        Row(Modifier.selectableGroup().testTag("phone-project-labels"), horizontalArrangement = Arrangement.spacedBy(PhoneTheme.space2)) {
            for (labels in PhoneProjectLabels.entries) {
                val words = if (labels == PhoneProjectLabels.Icons) PhoneMessages.`phoneSettingsProjectLabelsIcons`()
                    else PhoneMessages.`phoneSettingsProjectLabelsNames`()
                val picked = labels == chosen
                Box(
                    Modifier.weight(1f).heightIn(min = 48.dp)
                        .background(if (picked) palette.raised else palette.panel, RoundedCornerShape(PhoneTheme.controlRadius))
                        .border(1.dp, if (picked) palette.accent else palette.line, RoundedCornerShape(PhoneTheme.controlRadius))
                        .testTag("phone-project-labels-" + labels.raw)
                        .selectable(selected = picked, role = Role.RadioButton) { appearance.label(labels) },
                    contentAlignment = Alignment.Center,
                ) { Text(words, style = PhoneFonts.callout, color = palette.text) }
            }
        }
        Text(PhoneMessages.`phoneSettingsProjectLabelsDeviceScope`(`device` = device), style = PhoneFonts.callout, color = palette.secondary)
    }
    Spacer(Modifier.height(PhoneTheme.space2))
}

/**
 * The computer's System Light/Dark switch above the tiles (docs/themes.md, "Following the computer"), in its words: on,
 * the phone wears its light pick while Android is in Light and its dark pick while it is in Dark, and the line under it
 * says which Android is in now. The whole row turns it, so a tap or Enter on its words does as the switch.
 */
@Composable
private fun ThemeFollow(appearance: PhoneAppearance) {
    val palette = LocalPalette.current
    val systemDark = LocalSystemDark.current
    val look by appearance.look.collectAsState()
    val on = look == LookChoice.Device
    val now = if (systemDark) PhoneMessages.`settingsAppearanceFollowNowDark`() else PhoneMessages.`settingsAppearanceFollowNowLight`()
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp)
            .toggleable(value = on, role = Role.Switch) { appearance.follow(it, systemDark) }
            .testTag("phone-theme-follow"),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(PhoneTheme.space3),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(PhoneTheme.space2)) {
                Text(PhoneMessages.`settingsAppearanceFollowSystem`(), style = PhoneFonts.body, color = palette.text)
                PhoneMark(PhoneMessages.`settingsForkBadge`(), tag = "phone-theme-follow-fork")
            }
            Text("${PhoneMessages.`settingsAppearanceFollowDescription`()} $now", style = PhoneFonts.callout, color = palette.secondary)
        }
        Switch(
            checked = on, onCheckedChange = null,
            colors = SwitchDefaults.colors(
                checkedThumbColor = palette.onAccent, checkedTrackColor = palette.accent,
                uncheckedThumbColor = palette.secondary, uncheckedTrackColor = palette.panel, uncheckedBorderColor = palette.lineStrong,
            ),
        )
    }
}

/**
 * Theme as one group of tiles, as on the computer: Dark, Light and each built-in theme under its maker's name, then the
 * person's own under Yours, each a small window in its own colors. A tap applies the pick at once; with the group
 * focused, the arrow keys move the pick.
 *
 * Under Device, the switch above turned on, the tiles take the computer's shape: a Light theme group, then a Dark theme
 * group, whatever Android's mode, then Yours. A tap sets the pick of the tile's own base. The worn pick's tile is filled
 * and outlined with the accent and the other pick's outlined in the neutral strong line, so one tile is lit, each with
 * its sun or moon, and Now marks Android's mode. With the
 * tiles focused, the left and right arrows move the ringed pick and the up and down arrows move the ring between them.
 */
@Composable
private fun ThemeTiles(appearance: PhoneAppearance) {
    val palette = LocalPalette.current
    val systemDark = LocalSystemDark.current
    val look by appearance.look.collectAsState()
    val ownThemes by appearance.ownThemes.collectAsState()
    val picks by appearance.picks.collectAsState()
    val following = look == LookChoice.Device
    var focused by remember { mutableStateOf(false) }
    // The ring starts on the Light theme group, the top one, so the keys to reach a row below never depend on Android's mode.
    var keyedDark by remember { mutableStateOf(false) }
    val tile = TileLook(look, following, picks, systemDark, ownThemes, appearance::choose)
    Column(
        Modifier.fillMaxWidth().testTag("phone-theme").onFocusChanged { focused = it.isFocused }.onKeyEvent { event ->
            if (event.type != KeyEventType.KeyDown) return@onKeyEvent false
            when (event.key) {
                Key.DirectionLeft -> { appearance.step(-1, keyedDark); true }
                Key.DirectionRight -> { appearance.step(1, keyedDark); true }
                Key.DirectionUp -> if (following && keyedDark) { keyedDark = false; true } else if (following) false else { appearance.step(-1); true }
                Key.DirectionDown -> if (following && !keyedDark) { keyedDark = true; true } else if (following) false else { appearance.step(1); true }
                else -> false
            }
        }.focusable(),
        verticalArrangement = Arrangement.spacedBy(PhoneTheme.space3),
    ) {
        if (following) {
            for (dark in listOf(false, true)) {
                val ringed = focused && keyedDark == dark
                Column(
                    // Drawn outside the group, so ringing it moves no tile.
                    Modifier.drawBehind {
                        if (ringed) {
                            val out = PhoneTheme.space2.toPx()
                            drawRoundRect(
                                palette.accent, topLeft = Offset(-out, -out),
                                size = Size(size.width + 2 * out, size.height + 2 * out),
                                cornerRadius = CornerRadius(PhoneTheme.controlRadius.toPx()),
                                style = Stroke(1.5.dp.toPx()),
                            )
                        }
                    },
                    verticalArrangement = Arrangement.spacedBy(PhoneTheme.space2),
                ) {
                    PickHeading(dark, now = systemDark == dark)
                    TileGrid(LookChoice.themes.filter { it.isDark(ownThemes) == dark }, tile)
                }
            }
        } else {
            TileGrid(LookChoice.themes, tile)
        }
        if (ownThemes.isNotEmpty()) {
            Text(
                PhoneMessages.`settingsAppearanceThemeYours`(), style = PhoneFonts.callout, color = palette.secondary,
                modifier = Modifier.semantics { heading() }.testTag("phone-theme-yours"),
            )
            TileGrid(ownThemes.map { LookChoice.Own(it.id) }, tile)
        }
    }
}

/** What every tile reads to draw its state: the choice, Device's picks and Android's mode. */
private class TileLook(
    val look: LookChoice, val following: Boolean, val picks: PhoneThemePicks, val systemDark: Boolean,
    val ownThemes: List<PhoneOwnTheme>, val choose: (LookChoice) -> Unit,
) {
    /** Under Device, the picks a tile holds, Light's first; otherwise none. */
    fun marks(choice: LookChoice): List<Boolean> = if (!following) emptyList() else listOf(false, true).filter { picks.worn(it) == choice }

    /** Filled is what the window wears; outlined is the pick waiting for the other mode. */
    fun worn(choice: LookChoice): Boolean = if (following) systemDark in marks(choice) else choice == look

    fun picked(choice: LookChoice): Boolean = worn(choice) || marks(choice).isNotEmpty()
}

/** A pick's heading: its sun or moon, its name and, for Android's own mode, Now. */
@Composable
private fun PickHeading(dark: Boolean, now: Boolean) {
    val palette = LocalPalette.current
    Row(
        Modifier.semantics(mergeDescendants = true) { heading() }.testTag(if (dark) "phone-theme-dark-pick" else "phone-theme-light-pick"),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(PhoneTheme.space2),
    ) {
        Icon(if (dark) PhoneIcons.moon else PhoneIcons.sun, contentDescription = null, tint = palette.secondary, modifier = Modifier.size(12.dp))
        Text(
            if (dark) PhoneMessages.`settingsAppearanceThemeDarkPick`() else PhoneMessages.`settingsAppearanceThemeLightPick`(),
            style = PhoneFonts.callout, color = palette.text,
        )
        if (now) {
            Text(
                PhoneMessages.`settingsAppearanceThemeNow`(), style = PhoneFonts.mono, color = palette.accent,
                modifier = Modifier.border(1.dp, palette.accent, CircleShape).padding(horizontal = 6.dp, vertical = 1.dp)
                    .testTag("phone-theme-now"),
            )
        }
    }
}

@Composable
private fun TileGrid(choices: List<LookChoice>, tile: TileLook) {
    val palette = LocalPalette.current
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val gap = PhoneTheme.space2
        // A tile widens with the font scale, so a theme's name keeps whole words at the phone's largest text.
        val size = 96.dp * LocalDensity.current.fontScale
        val columns = maxOf(1, ((maxWidth + gap) / (size + gap)).toInt())
        val width = (maxWidth - gap * (columns - 1)) / columns
        Column(verticalArrangement = Arrangement.spacedBy(gap)) {
            for (row in choices.chunked(columns)) {
                Row(horizontalArrangement = Arrangement.spacedBy(gap)) {
                    for (choice in row) {
                        val worn = tile.worn(choice)
                        val picked = tile.picked(choice)
                        val marks = tile.marks(choice)
                        val words = lookWords(choice, tile.ownThemes)
                        val spoken = when (marks) {
                            listOf(false, true) -> PhoneMessages.`settingsAppearanceThemeBothPicks`(`name` = words)
                            listOf(false) -> PhoneMessages.`settingsAppearanceThemeIsLightPick`(`name` = words)
                            listOf(true) -> PhoneMessages.`settingsAppearanceThemeIsDarkPick`(`name` = words)
                            else -> words
                        }
                        Column(
                            Modifier.width(width).clip(RoundedCornerShape(PhoneTheme.controlRadius))
                                .background(if (worn) palette.accentDim else palette.panel.copy(alpha = 0f))
                                .border(
                                    1.dp,
                                    if (worn) palette.accent else if (picked) palette.lineStrong else palette.line,
                                    RoundedCornerShape(PhoneTheme.controlRadius),
                                )
                                .clickable(role = Role.RadioButton) { tile.choose(choice) }
                                .semantics { contentDescription = spoken; selected = picked }
                                .padding(PhoneTheme.space2).testTag("phone-theme-${choice.raw}"),
                            verticalArrangement = Arrangement.spacedBy(PhoneTheme.space2),
                        ) {
                            Swatch(choice, tile.ownThemes)
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(words, style = PhoneFonts.caption, color = if (picked) palette.text else palette.secondary,
                                    maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                                for (dark in marks) {
                                    Icon(if (dark) PhoneIcons.moon else PhoneIcons.sun, contentDescription = null,
                                        tint = palette.secondary, modifier = Modifier.size(12.dp))
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

/** A small window in a theme's own colors; Device, which has no tile of its own, would show Dark and Light side by side. */
@Composable
private fun Swatch(choice: LookChoice, ownThemes: List<PhoneOwnTheme>) {
    val shape = RoundedCornerShape(6.dp)
    when (choice) {
        LookChoice.Device -> Row(Modifier.fillMaxWidth().clip(shape)) {
            Box(Modifier.weight(1f)) { Window(PhonePalette.Dark, RoundedCornerShape(0.dp), half = true) }
            Box(Modifier.weight(1f)) { Window(PhonePalette.Light, RoundedCornerShape(0.dp), half = true) }
        }
        LookChoice.Dark -> Window(PhonePalette.Dark, shape)
        LookChoice.Light -> Window(PhonePalette.Light, shape)
        is LookChoice.Theme -> Window(choice.theme.palette, shape)
        is LookChoice.Own -> {
            val theme = ownThemes.firstOrNull { it.id == choice.id }
            val base = if (theme?.isDark != false) PhonePalette.Dark else PhonePalette.Light
            Window(theme?.let { PhonePalette.of(it.tokens, base, ::cssColor) } ?: base, shape)
        }
    }
}

/** The window's background, a card with a line of words, and the calm, working and person's colors. */
@Composable
private fun Window(palette: PhonePalette, shape: RoundedCornerShape, half: Boolean = false) {
    Box(
        Modifier.fillMaxWidth().heightIn(min = 44.dp).clip(shape).background(palette.background).border(1.dp, palette.line, shape)
            .padding(6.dp),
        contentAlignment = Alignment.BottomStart,
    ) {
        Row(
            Modifier.fillMaxWidth().background(palette.surface, RoundedCornerShape(4.dp)).padding(horizontal = 6.dp, vertical = 5.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(Modifier.weight(1f).height(3.dp).background(palette.text, CircleShape))
            if (!half) {
                Box(Modifier.size(8.dp).background(palette.accent, CircleShape))
                Box(Modifier.size(8.dp).background(palette.hot, CircleShape))
                Box(Modifier.size(8.dp).background(palette.captain, CircleShape))
            } else Box(Modifier.size(8.dp).background(palette.accent, CircleShape))
        }
    }
}

/**
 * About's last row, the published privacy policy in the phone's browser, as the iPhone's About ends; Google Play asks
 * for the policy inside the app as well as on its listing.
 */
@Composable
private fun PrivacyPolicyLink() {
    val palette = LocalPalette.current
    // A phone with no app for https links makes openUri throw; the press then does nothing.
    val links = LocalUriHandler.current
    Text(
        PhoneMessages.`phoneSettingsPrivacy`(), style = PhoneFonts.callout, color = palette.accent,
        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)
            .clickable(role = Role.Button) { runCatching { links.openUri(PhoneContract.privacyPolicyPage) } }
            .padding(horizontal = PhoneTheme.space3, vertical = PhoneTheme.space2).wrapContentHeight(Alignment.CenterVertically)
            .testTag("privacy-policy"),
    )
}

/**
 * The switch at the top of the list: First mate, the computer's settings (the captain's name for that side rather than
 * the computer's own), and This phone. Each side is a button, so the arrows and Enter reach it as they reach a row.
 */
@Composable
private fun SideSwitch(phoneSide: Boolean, choose: (Boolean) -> Unit) {
    val palette = LocalPalette.current
    SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().testTag("settings-sides")) {
        val sides = listOf(false to PhoneMessages.`phoneSettingsSideFirstMate`(), true to PhoneMessages.`phoneSettingsThisPhone`())
        sides.forEachIndexed { index, (phone, label) ->
            SegmentedButton(
                selected = phoneSide == phone, onClick = { choose(phone) },
                shape = SegmentedButtonDefaults.itemShape(index, sides.size),
                colors = SegmentedButtonDefaults.colors(
                    activeContainerColor = palette.accentDim, activeContentColor = palette.text,
                    inactiveContainerColor = palette.panel, inactiveContentColor = palette.secondary,
                    activeBorderColor = palette.line, inactiveBorderColor = palette.line,
                ),
                icon = {},
                modifier = Modifier.testTag(if (phone) "settings-side-phone" else "settings-side-computer"),
            ) { Text(label, style = PhoneFonts.subheadline, maxLines = 1, overflow = TextOverflow.Ellipsis) }
        }
    }
}

/** Notifications' row in a word: On while this phone gets a notification for each card, Off otherwise. */
@Composable
private fun notificationsState(pushes: com.getinfinitary.kit.PhonePushes, session: PhoneSession): String {
    val permission by pushes.permission.collectAsState()
    val available by pushes.available.collectAsState()
    val takes by session.homeTakesPushes.collectAsState()
    return if (available && takes != false && permission == PhonePushPermission.On) PhoneMessages.`phoneSettingsStateOn`()
    else PhoneMessages.`phoneSettingsStateOff`()
}

/** Secrets approvals' row in a few words: On, Off, the computer to confirm on, or that approvals need setting up again. */
@Composable
private fun approvalsState(secrets: PhoneSecrets, computer: String): String {
    // Each flow the standing reads beside the approvals the sheet already reads, so a new key or damage redraws the row.
    secrets.key.collectAsState().value
    secrets.damage.collectAsState().value
    return when (secrets.standing) {
        PhoneSecrets.Standing.Enrolled -> PhoneMessages.`phoneSettingsStateOn`()
        PhoneSecrets.Standing.Offered -> PhoneMessages.`phoneSettingsStateConfirm`(`computer` = computer)
        PhoneSecrets.Standing.Damaged -> PhoneMessages.`phoneSettingsSetUpAgain`()
        else -> PhoneMessages.`phoneSettingsStateOff`()
    }
}

@Composable
private fun Heading(words: String) {
    Text(words, style = PhoneFonts.title, color = LocalPalette.current.text, modifier = Modifier.semantics { heading() })
}

@Composable
private fun Group(content: @Composable () -> Unit) {
    val palette = LocalPalette.current
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(PhoneTheme.cardRadius)).background(palette.raised)
            .border(1.dp, palette.line, RoundedCornerShape(PhoneTheme.cardRadius)),
    ) { content() }
}

@Composable
private fun SettingsRow(
    title: String, detail: String, icon: androidx.compose.ui.graphics.vector.ImageVector?, tag: String, focus: FocusRequester? = null,
    /** A short word after the title, such as Fork on a section only this fork has, as the computer's badge marks it. */
    mark: String? = null,
    open: () -> Unit,
) {
    val palette = LocalPalette.current
    Row(
        Modifier.fillMaxWidth().then(if (focus != null) Modifier.focusRequester(focus) else Modifier).clickable(role = Role.Button, onClick = open).padding(PhoneTheme.space3).testTag(tag),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) {
            Icon(icon, contentDescription = null, tint = palette.text, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(PhoneTheme.space3))
        }
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(PhoneTheme.space2)) {
                Text(title, style = PhoneFonts.body, color = palette.text)
                if (mark != null) {
                    Text(
                        mark, style = PhoneFonts.micro, color = palette.accent,
                        modifier = Modifier.background(palette.accent.copy(alpha = 0.14f), RoundedCornerShape(4.dp))
                            .padding(horizontal = 5.dp, vertical = 1.dp).testTag("$tag-mark"),
                    )
                }
            }
            Text(detail, style = PhoneFonts.caption, color = palette.secondary, maxLines = 2)
        }
        RowChevron()
    }
}

/** An own theme under the name the person gave it; every other choice under its own words. */
internal fun lookWords(look: LookChoice, ownThemes: List<PhoneOwnTheme>): String =
    (look as? LookChoice.Own)?.let { own -> ownThemes.firstOrNull { it.id == own.id }?.name } ?: look.words

internal fun reachWords(reach: PhoneReach, overTailscale: Boolean): String = when {
    reach != PhoneReach.InReach -> PhoneMessages.`phoneReachOutOfReach`()
    overTailscale -> PhoneMessages.`phoneReachLiveTailscale`()
    else -> PhoneMessages.`phoneReachLive`()
}

private fun appVersion(context: Context): String =
    runCatching { context.packageManager.getPackageInfo(context.packageName, 0).versionName }.getOrNull() ?: "0.0.0"

/** The computer's six pages as last read, null for one it has not answered. */
private data class SettingsPages(
    val projects: PhoneProjectsPage?, val intelligence: PhoneIntelligencePage?, val runbooks: PhoneRunbooksPage?,
    val usage: PhoneUsagePage?, val automation: PhoneAutomationPage?, val features: PhoneFeaturesPage?,
) {
    fun of(page: SettingsPage): Summarized? = when (page) {
        SettingsPage.Projects -> projects?.let { Summarized(it.summary) }
        SettingsPage.Intelligence -> intelligence?.let { Summarized(it.summary) }
        SettingsPage.Runbooks -> runbooks?.let { Summarized(it.summary) }
        SettingsPage.Usage -> usage?.let { Summarized(it.summary) }
        SettingsPage.Automation -> automation?.let { Summarized(it.summary) }
        SettingsPage.Features -> features?.let { Summarized(PhoneMessages.`phoneSettingsFeaturesSummary`()) }
        else -> null
    }

    data class Summarized(val summary: String)
}

/** Whether the page is one of this phone's own, under the switch's This phone. */
private val SettingsPage.onPhoneSide: Boolean
    get() = this == SettingsPage.Notifications || this == SettingsPage.Appearance || this == SettingsPage.Approvals || this == SettingsPage.About

private val SettingsPage.title: String
    get() = when (this) {
        SettingsPage.Projects -> PhoneMessages.`panelSettingsProjects`()
        SettingsPage.Intelligence -> PhoneMessages.`panelSettingsIntelligence`()
        SettingsPage.Runbooks -> PhoneMessages.`panelSettingsRunbooks`()
        SettingsPage.Usage -> PhoneMessages.`panelSettingsUsage`()
        SettingsPage.Automation -> PhoneMessages.`panelSettingsAutomation`()
        SettingsPage.Knowledge -> PhoneMessages.`panelSettingsKnowledge`()
        SettingsPage.Features -> PhoneMessages.`panelSettingsFork`()
        else -> ""
    }

/** Whether only this fork has the section, which its row marks Fork. */
private val SettingsPage.fork: Boolean get() = this == SettingsPage.Knowledge || this == SettingsPage.Features

/** What the Features pages need beside the reading: the open feature and Ask about this. */
private class ForkFeatures(val feature: PhoneFeaturePage?, val ask: (String) -> Unit)

/** One of the computer's own pages, or what opens over it, as the computer last answered it. */
@Composable
private fun ComputerSettingsPage(
    page: SettingsPage, detail: SettingsDetail?, pages: SettingsPages, rule: PhoneRulePage?, settings: PhoneSettings, changes: Boolean,
    open: (SettingsDetail, Boolean) -> Unit, turnOn: (String) -> Unit, back: () -> Unit, fork: ForkFeatures,
) {
    when (detail) {
        is SettingsDetail.Rule -> rule?.takeIf { it.id == detail.id }?.let { shown ->
            RulePage(shown, settings, changes) { open(SettingsDetail.Review(shown.id), true) }
        }
        is SettingsDetail.Review -> rule?.takeIf { it.id == detail.id }?.let { shown ->
            // The reading that answers Turn on has no review left, and the page leaves only once Turn on returns; until
            // then it keeps the review it showed, so the sheet never shrinks to an empty page.
            val kept = remember(detail.id) { arrayOfNulls<PhoneRulePage.Review>(1) }
            (shown.review?.also { kept[0] = it } ?: kept[0])?.let { review ->
                RuleReviewPage(shown, review, settings, changes, turnOn = { turnOn(shown.id) }, back = back)
            }
        }
        is SettingsDetail.Project -> pages.projects?.projects?.firstOrNull { it.id == detail.id }?.let { ProjectPage(it, settings, changes) }
        is SettingsDetail.Feature -> fork.feature?.takeIf { it.id == detail.id }?.let { shown ->
            FeaturePage(shown, settings, changes, ask = { fork.ask(shown.ask.draft) })
        }
        null -> {
            Heading(page.title)
            when (page) {
                SettingsPage.Projects -> pages.projects?.let { ProjectsPage(it) { id -> open(SettingsDetail.Project(id), false) } }
                SettingsPage.Intelligence -> pages.intelligence?.let { IntelligencePage(it) }
                SettingsPage.Runbooks -> pages.runbooks?.let { RunbooksPage(it, settings, changes) }
                SettingsPage.Usage -> pages.usage?.let { UsagePage(it, settings) }
                SettingsPage.Features -> pages.features?.let { features ->
                    val scope = rememberCoroutineScope()
                    val find by settings.featuresFind.collectAsState()
                    FeaturesPage(features, find, onFind = { words -> scope.launch { settings.findFeatures(words) } }) { id ->
                        open(SettingsDetail.Feature(id), false)
                    }
                }
                SettingsPage.Automation -> pages.automation?.let { automation ->
                    AutomationPage(
                        automation, settings, changes,
                        open = { id -> open(SettingsDetail.Rule(id), false) },
                        review = { id -> open(SettingsDetail.Review(id), false) },
                    )
                }
                else -> Unit
            }
        }
    }
}

/** Settings' Back, over every page but the list. */
@Composable
private fun SettingsBack(back: () -> Unit) {
    val palette = LocalPalette.current
    Row(
        Modifier.clip(RoundedCornerShape(PhoneTheme.controlRadius)).clickable(role = Role.Button, onClick = back)
            .padding(vertical = PhoneTheme.space2).testTag("settings-back"),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        BackChevron(18.dp, palette.accent)
        Spacer(Modifier.width(PhoneTheme.space2))
        Text(PhoneMessages.`phoneSettingsBack`(), style = PhoneFonts.callout, color = palette.accent)
    }
}

/**
 * Settings → Knowledge (docs/android.md, "Knowledge in Settings"), the iPhone's `PhoneKnowledgePage`: the Knowledge
 * panel's browser card, the computer's own Settings → Knowledge, run in the panel's page at the place it last kept. Its
 * rules read only here; the first mate changes one. Only the shown page runs: one left is born again from its kept
 * place, and an Escape the browser did not use leaves for the list.
 */
@Composable
private fun KnowledgePage(panels: PanelsModel, escaped: () -> Unit, modifier: Modifier) {
    val palette = LocalPalette.current
    val panel = panels.knowledge
    val entry = panel?.let { panels.knowledgePlace.page(it, PhoneMessages.`panelSettingsKnowledge`()) }
    val leave by rememberUpdatedState(escaped)
    LaunchedEffect(entry) { if (entry != null) panels.knowledgePage(entry) { leave() } }
    DisposableEffect(panels) { onDispose { panels.closeKnowledge() } }
    Column(modifier.fillMaxWidth().testTag("phone-knowledge"), verticalArrangement = Arrangement.spacedBy(PhoneTheme.space2)) {
        val page = panels.knowledgePage
        val stand = page?.stand
        when {
            page == null -> Unit
            stand is PanelPage.Stand.CouldNotOpen ->
                Text(PhonePanelWords.couldNotOpen(stand.failure), style = PhoneFonts.callout, color = palette.secondary)
            stand == PanelPage.Stand.Unresponsive -> {
                Text(PhonePanelWords.unresponsive, style = PhoneFonts.callout, color = palette.secondary)
                PhoneButton(PhonePanelWords.retry, tag = "knowledge-retry", onClick = page::retry)
            }
            else -> PanelView(
                page, "knowledge-browser",
                Modifier.fillMaxWidth().weight(1f).alpha(if (stand == PanelPage.Stand.Drawn) 1f else 0f),
                fill = true,
            )
        }
    }
}
