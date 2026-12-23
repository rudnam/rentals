package com.rudnam.rentals.feature.notes

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.rudnam.rentals.core.data.NotesRepository
import com.rudnam.rentals.core.data.Outcome
import com.rudnam.rentals.core.model.MAX_NOTE_LENGTH
import com.rudnam.rentals.core.model.Note
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

data class NotesUiState(
    val notes: List<Note> = emptyList(),
    /** Nothing on the phone yet, and the first fetch hasn't answered. */
    val loading: Boolean = true,
    /** Pulled to refresh, and waiting for the server. */
    val refreshing: Boolean = false,
    /** The new note being written. */
    val draft: String = "",
    /** Why the last refresh didn't work (offline, say); the list is the phone's copy meanwhile. */
    val problem: Outcome<Unit>? = null,
) {
    val canAdd: Boolean get() = draft.isNotBlank()
}

/** What the notes page's controls do. */
interface NotesActions {
    fun setDraft(draft: String)
    fun add()
    fun delete(id: Long)
    fun refresh()
}

@HiltViewModel
class NotesViewModel @Inject constructor(
    private val notes: NotesRepository,
) : ViewModel(), NotesActions {
    private val local = MutableStateFlow(Local())

    /** What's this page's own, rather than the repository's. */
    private data class Local(val fetched: Boolean = false, val refreshing: Boolean = false, val draft: String = "", val problem: Outcome<Unit>? = null)

    val state: StateFlow<NotesUiState> = combine(notes.notes, local) { list, l ->
        NotesUiState(list, loading = list.isEmpty() && !l.fetched, refreshing = l.refreshing, draft = l.draft, problem = l.problem)
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), NotesUiState())

    init {
        fetch()
    }

    override fun setDraft(draft: String) = local.update { it.copy(draft = draft.take(MAX_NOTE_LENGTH)) }

    override fun add() {
        val body = local.value.draft
        if (body.isBlank()) return
        local.update { it.copy(draft = "") }
        viewModelScope.launch { notes.add(body) }
    }

    override fun delete(id: Long) {
        viewModelScope.launch { notes.delete(id) }
    }

    override fun refresh() {
        if (local.value.refreshing) return
        local.update { it.copy(refreshing = true) }
        fetch()
    }

    private fun fetch() {
        viewModelScope.launch {
            val outcome = notes.refresh()
            local.update { it.copy(fetched = true, refreshing = false, problem = outcome.takeUnless { o -> o is Outcome.Done || o is Outcome.SignedOut }) }
        }
    }
}
