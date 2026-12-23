package com.rudnam.rentals.ui.settings

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import com.rudnam.rentals.BuildConfig
import com.rudnam.rentals.R
import com.rudnam.rentals.core.designsystem.component.RentalsCard
import com.rudnam.rentals.core.designsystem.component.CardTitle
import com.rudnam.rentals.core.designsystem.component.ErrorText
import com.rudnam.rentals.core.designsystem.component.Hint
import com.rudnam.rentals.core.designsystem.component.LinkButton
import com.rudnam.rentals.core.designsystem.component.Page
import com.rudnam.rentals.core.designsystem.component.PrimaryButton
import com.rudnam.rentals.core.designsystem.component.SecondaryButton
import com.rudnam.rentals.core.designsystem.component.Segmented
import com.rudnam.rentals.core.designsystem.component.SettingRow
import com.rudnam.rentals.core.designsystem.theme.RentalsTheme
import com.rudnam.rentals.core.datastore.Appearance
import com.rudnam.rentals.core.ui.SubPage
import com.rudnam.rentals.core.ui.problem
import kotlinx.serialization.Serializable

@Serializable
data object SettingsRoute

fun NavGraphBuilder.settingsScreen(onBack: () -> Unit, onLeaveDemo: () -> Unit) {
    composable<SettingsRoute> {
        val viewModel: SettingsViewModel = hiltViewModel()
        val state by viewModel.state.collectAsStateWithLifecycle()
        val context = LocalContext.current
        Page {
            SettingsScreen(
                state,
                viewModel,
                onBack = onBack,
                onLeaveDemo = onLeaveDemo,
                // Android 13+ keeps a language for each app in its own settings; before that the app follows the phone.
                onLanguage = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    { context.startActivity(Intent(Settings.ACTION_APP_LOCALE_SETTINGS, Uri.fromParts("package", context.packageName, null))) }
                } else {
                    null
                },
            )
        }
    }
}

/** The settings page (web/src/app/Shell's menu): the account, the appearance, the language. */
@Composable
fun SettingsScreen(
    state: SettingsUiState,
    actions: SettingsActions,
    onBack: () -> Unit,
    onLeaveDemo: () -> Unit,
    onLanguage: (() -> Unit)?,
    version: String = BuildConfig.VERSION_NAME,
) {
    val me = state.me
    SubPage(onBack = onBack, title = stringResource(R.string.settings)) {
        RentalsCard(Modifier.fillMaxWidth()) {
            CardTitle(stringResource(R.string.account))
            if (me != null) SettingRow(stringResource(R.string.signed_in_as), detail = me.email)
            if (me?.demo == true) {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    PrimaryButton(stringResource(R.string.demo_create), onLeaveDemo, Modifier.fillMaxWidth())
                    SecondaryButton(stringResource(R.string.end_demo), actions::signOut, Modifier.fillMaxWidth())
                }
            } else {
                SecondaryButton(stringResource(R.string.sign_out), actions::signOut, Modifier.fillMaxWidth())
            }
        }
        RentalsCard(Modifier.fillMaxWidth()) {
            CardTitle(stringResource(R.string.appearance))
            val choices = listOf(Appearance.System, Appearance.Light, Appearance.Dark)
            Segmented(
                options = listOf(stringResource(R.string.appearance_auto), stringResource(R.string.appearance_light), stringResource(R.string.appearance_dark)),
                selected = choices.indexOf(state.appearance),
                onSelect = { actions.setAppearance(choices[it]) },
            )
            SettingRow(stringResource(R.string.language), detail = stringResource(R.string.language_device), onClick = onLanguage)
        }
        if (me?.demo != true) {
            LinkButton(stringResource(R.string.delete_account), actions::askToDelete, danger = true)
        }
        Hint(stringResource(R.string.version, version))
    }
    if (state.deleting && me != null) DeleteDialog(state, me.hasPassword, me.email, actions)
}

/** Deleting the account, confirmed with the password (or the email, for an account that signs in with Google). */
@Composable
private fun DeleteDialog(state: SettingsUiState, withPassword: Boolean, email: String, actions: SettingsActions) {
    var confirmation by rememberSaveable { mutableStateOf("") }
    val colors = RentalsTheme.colors
    AlertDialog(
        onDismissRequest = { if (!state.busy) actions.cancelDelete() },
        containerColor = colors.surface,
        title = { Text(stringResource(R.string.delete_account)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(stringResource(R.string.delete_account_body), style = MaterialTheme.typography.bodyMedium)
                OutlinedTextField(
                    confirmation,
                    { confirmation = it },
                    label = { Text(stringResource(if (withPassword) R.string.delete_password else R.string.delete_email)) },
                    placeholder = if (withPassword) null else ({ Text(email) }),
                    singleLine = true,
                    visualTransformation = if (withPassword) PasswordVisualTransformation() else VisualTransformation.None,
                    keyboardOptions = KeyboardOptions(keyboardType = if (withPassword) KeyboardType.Password else KeyboardType.Email),
                    modifier = Modifier.fillMaxWidth(),
                )
                state.problem?.problem()?.let { ErrorText(it) }
            }
        },
        confirmButton = {
            PrimaryButton(stringResource(R.string.delete_confirm), { actions.delete(confirmation) }, enabled = confirmation.isNotBlank() && !state.busy, danger = true)
        },
        dismissButton = { LinkButton(stringResource(R.string.cancel), actions::cancelDelete, enabled = !state.busy, quiet = true) },
    )
}
