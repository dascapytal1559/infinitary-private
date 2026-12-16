package com.getinfinitary.app

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentDataType
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDataType
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.password
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.getinfinitary.kit.PhoneMessages
import com.getinfinitary.kit.PhoneStepPassword

/**
 * An administrator step's masked password field, as the computer's StepPasswordField draws it between the card's body and
 * its buttons: labelled with the computer's name, with one line saying only sudo there reads it. A step on several
 * computers picks one first, which empties the field, since one computer's password never goes to another. The keyboard's
 * action runs the step. The value lives in the caller alone, which sends it with the button's pass and lets go of it.
 *
 * The field's content data type is None, so no password manager offers to fill or save it, and `password()` hides what a
 * screen reader would speak. It reports its focus and place to the card, which rests it above the keyboard as it does a reply.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun StepPasswordField(
    step: PhoneStepPassword,
    value: String,
    computer: String,
    enabled: Boolean,
    onValue: (String) -> Unit,
    onComputer: (String) -> Unit,
    onRun: () -> Unit,
    focus: FocusRequester,
    onFocus: (Boolean) -> Unit,
    onPlaced: (LayoutCoordinates) -> Unit,
) {
    val palette = LocalPalette.current
    val named = step.computers.firstOrNull { it.id == computer } ?: step.computers.first()
    val label = PhoneMessages.`cardRequiredActionPasswordField`(`computer` = named.name)
    val shape = RoundedCornerShape(PhoneTheme.controlRadius)
    // The field leaves the card with a turn to its back too, which must not leave the card thinking it still types.
    DisposableEffect(step.pass) { onDispose { onFocus(false) } }
    Column(Modifier.fillMaxWidth().padding(horizontal = PhoneTheme.space4, vertical = PhoneTheme.space2).onGloballyPositioned(onPlaced), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (step.computers.size > 1) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(PhoneTheme.space2), verticalArrangement = Arrangement.spacedBy(PhoneTheme.space2)) {
                for (entry in step.computers) {
                    val picked = entry.id == named.id
                    Text(
                        entry.name, style = PhoneFonts.callout.copy(fontWeight = if (picked) FontWeight.Medium else FontWeight.Normal),
                        color = if (picked) palette.accent else palette.secondary,
                        modifier = Modifier.heightIn(min = 48.dp)
                            .clickable(enabled = enabled, role = Role.RadioButton) { onComputer(entry.id) }
                            .semantics { selected = picked; contentDescription = PhoneMessages.`cardRequiredActionPasswordComputer`() + ", " + entry.name }
                            .padding(vertical = 13.dp, horizontal = PhoneTheme.space2).testTag("step-password-computer-${entry.id}"),
                    )
                }
            }
        }
        Text(label, style = PhoneFonts.callout.copy(fontWeight = FontWeight.Medium), color = palette.text)
        BasicTextField(
            value = value, onValueChange = onValue, enabled = enabled, singleLine = true,
            textStyle = PhoneFonts.callout.copy(color = palette.text), cursorBrush = SolidColor(palette.accent),
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, autoCorrectEnabled = false, imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { onRun() }),
            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)
                .focusRequester(focus).onFocusChanged { onFocus(it.isFocused) }
                .semantics { contentDescription = label; password(); contentDataType = ContentDataType.None }.testTag("step-password"),
            decorationBox = { inner ->
                Box(
                    Modifier.fillMaxWidth().background(palette.panel, shape).border(1.dp, palette.line, shape)
                        .padding(horizontal = PhoneTheme.space3, vertical = 13.dp),
                    contentAlignment = Alignment.CenterStart,
                ) {
                    inner()
                }
            },
        )
        Text(PhoneMessages.`cardRequiredActionPasswordNote`(`computer` = named.name), style = PhoneFonts.caption, color = palette.secondary)
    }
}
