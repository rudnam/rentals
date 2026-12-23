package com.rudnam.rentals

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.rudnam.rentals.core.data.Outcome
import com.rudnam.rentals.core.data.UpdateRepository
import com.rudnam.rentals.core.data.UserRepository
import com.rudnam.rentals.core.datastore.Appearance
import com.rudnam.rentals.core.datastore.SessionStore
import com.rudnam.rentals.core.datastore.UserPreferencesRepository
import com.rudnam.rentals.core.model.AppUpdate
import com.rudnam.rentals.ui.ShellActions
import com.rudnam.rentals.ui.ShellState
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.Clock
import javax.inject.Inject

/**
 * What the app as a whole shows: who's signed in, how it looks, and the
 * notices above the pages (a newer build, the demo, confirming the email).
 */
@HiltViewModel
class MainActivityViewModel @Inject constructor(
    session: SessionStore,
    preferences: UserPreferencesRepository,
    private val user: UserRepository,
    private val updates: UpdateRepository,
    private val clock: Clock,
) : ViewModel(), ShellActions {
    val uiState: StateFlow<MainUiState> = combine(session.token, preferences.preferences) { token, prefs ->
        MainUiState.Ready(signedIn = token != null, appearance = prefs.appearance)
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), MainUiState.Loading)

    private val update = MutableStateFlow<AppUpdate?>(null)
    private val confirmSent = MutableStateFlow(false)
    private var lastCheck: Long? = null

    override val shell: StateFlow<ShellState> = combine(user.me, update, confirmSent) { me, u, sent ->
        ShellState(me = me, update = u, confirmSent = sent)
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), ShellState())

    private val signedIn = session.token.map { it != null }.distinctUntilChanged()

    init {
        // Signed out (here, or the server ended the session): the next person starts from nothing.
        viewModelScope.launch {
            signedIn.drop(1).filter { !it }.collect { user.signOut() }
        }
        // Signed in: who it is, and a newer build. The first onResume comes before the stored
        // session has been read, so resumed() can't check for an update on its own at launch.
        viewModelScope.launch {
            signedIn.filter { it }.collect {
                launch { checkForUpdate() }
                user.refreshMe()
            }
        }
    }

    /** The app came into view. */
    fun resumed() {
        if ((uiState.value as? MainUiState.Ready)?.signedIn != true) return
        viewModelScope.launch { checkForUpdate() }
    }

    /** A newer build: when someone is signed in at launch, and at most hourly when the app comes back. */
    private suspend fun checkForUpdate() {
        lastCheck?.let { if (clock.millis() - it <= 60 * 60 * 1000) return }
        lastCheck = clock.millis()
        update.value = updates.check()
    }

    override fun updateLater() {
        val u = update.value ?: return
        update.value = null
        viewModelScope.launch { updates.later(u) }
    }

    override fun resendConfirmation() {
        viewModelScope.launch { if (user.resendConfirmation() is Outcome.Done) confirmSent.value = true }
    }

    /** From a demo to creating an account: signing out deletes the demo. */
    override fun leaveDemo() {
        viewModelScope.launch { user.signOut() }
    }
}

sealed interface MainUiState {
    data object Loading : MainUiState

    data class Ready(val signedIn: Boolean, val appearance: Appearance) : MainUiState
}
