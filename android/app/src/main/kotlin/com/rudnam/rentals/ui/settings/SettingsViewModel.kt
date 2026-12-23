package com.rudnam.rentals.ui.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.rudnam.rentals.core.data.Outcome
import com.rudnam.rentals.core.data.UserRepository
import com.rudnam.rentals.core.datastore.Appearance
import com.rudnam.rentals.core.datastore.UserPreferencesRepository
import com.rudnam.rentals.core.model.Me
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

data class SettingsUiState(
    val me: Me? = null,
    val appearance: Appearance = Appearance.System,
    /** The delete-account dialog is open. */
    val deleting: Boolean = false,
    val busy: Boolean = false,
    /** Why the account wasn't deleted (a wrong password, offline). */
    val problem: Outcome<Unit>? = null,
)

interface SettingsActions {
    fun setAppearance(appearance: Appearance)
    fun signOut()
    fun askToDelete()
    fun cancelDelete()

    /** [confirmation] is the password, or for an account without one, its email typed out. */
    fun delete(confirmation: String)
}

/** The account and this phone's app: how it looks, signing out, deleting the account. */
@HiltViewModel
class SettingsViewModel @Inject constructor(
    private val user: UserRepository,
    private val preferences: UserPreferencesRepository,
) : ViewModel(), SettingsActions {
    private val dialog = MutableStateFlow(SettingsUiState())

    val state: StateFlow<SettingsUiState> = combine(user.me, preferences.preferences, dialog) { me, prefs, d ->
        d.copy(me = me, appearance = prefs.appearance)
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), SettingsUiState())

    override fun setAppearance(appearance: Appearance) {
        viewModelScope.launch { preferences.setAppearance(appearance) }
    }

    // Signed out, the app goes back to signing in on its own (MainActivityViewModel follows the session).
    override fun signOut() {
        viewModelScope.launch { user.signOut() }
    }

    override fun askToDelete() = dialog.update { it.copy(deleting = true, problem = null) }

    override fun cancelDelete() = dialog.update { SettingsUiState() }

    override fun delete(confirmation: String) {
        val withPassword = state.value.me?.hasPassword ?: true
        dialog.update { it.copy(busy = true, problem = null) }
        viewModelScope.launch {
            val outcome = if (withPassword) user.deleteAccount(confirmation, null) else user.deleteAccount(null, confirmation.trim())
            dialog.update { if (outcome is Outcome.Done) SettingsUiState() else it.copy(busy = false, problem = outcome) }
        }
    }
}
