package com.rudnam.rentals.feature.notes

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.calculateEndPadding
import androidx.compose.foundation.layout.calculateStartPadding
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.IconButton
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.rudnam.rentals.core.designsystem.component.RentalsCard
import com.rudnam.rentals.core.designsystem.component.EmptyState
import com.rudnam.rentals.core.designsystem.component.ErrorText
import com.rudnam.rentals.core.designsystem.component.Hint
import com.rudnam.rentals.core.designsystem.component.PrimaryButton
import com.rudnam.rentals.core.designsystem.component.Skeleton
import com.rudnam.rentals.core.designsystem.icon.RentalsIcons
import com.rudnam.rentals.core.designsystem.icon.LineIcon
import com.rudnam.rentals.core.designsystem.theme.RentalsTheme
import com.rudnam.rentals.core.model.Note
import com.rudnam.rentals.core.model.Pending
import com.rudnam.rentals.core.ui.Dates
import com.rudnam.rentals.core.ui.MaxContentWidth
import com.rudnam.rentals.core.ui.currentLocale
import com.rudnam.rentals.core.ui.problem
import com.rudnam.rentals.core.ui.serverText

@Composable
internal fun NotesDestination(onOpenSettings: () -> Unit, banners: @Composable () -> Unit, viewModel: NotesViewModel = hiltViewModel()) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    NotesScreen(state, viewModel, onOpenSettings, banners)
}

/** The notes page (web/src/features/notes), drawn from [state]: a box for a new note, then the list, newest first. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NotesScreen(
    state: NotesUiState,
    actions: NotesActions,
    onOpenSettings: () -> Unit,
    banners: @Composable () -> Unit = {},
) {
    val colors = RentalsTheme.colors
    val insets = WindowInsets.safeDrawing.asPaddingValues()
    val dir = LocalLayoutDirection.current
    CompositionLocalProvider(LocalContentColor provides colors.text) {
        PullToRefreshBox(state.refreshing, onRefresh = actions::refresh, Modifier.fillMaxSize()) {
            LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(
                    start = insets.calculateStartPadding(dir) + 16.dp,
                    end = insets.calculateEndPadding(dir) + 16.dp,
                    top = insets.calculateTopPadding() + 4.dp,
                    bottom = insets.calculateBottomPadding() + 24.dp,
                ),
                verticalArrangement = Arrangement.spacedBy(10.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                item(key = "top") {
                    Column(Modifier.widthIn(max = MaxContentWidth), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(stringResource(R.string.notes), Modifier.weight(1f).semantics { heading() }, style = MaterialTheme.typography.headlineMedium)
                            IconButton(onClick = onOpenSettings) { LineIcon(RentalsIcons.settings, stringResource(R.string.settings)) }
                        }
                        banners()
                        NewNote(state, actions)
                        state.problem?.problem()?.let { ErrorText(it) }
                    }
                }
                when {
                    state.loading -> item(key = "loading") { Skeleton(Modifier.widthIn(max = MaxContentWidth)) }
                    state.notes.isEmpty() -> item(key = "empty") {
                        EmptyState(stringResource(R.string.no_notes), stringResource(R.string.no_notes_hint), Modifier.widthIn(max = MaxContentWidth))
                    }
                    else -> items(state.notes, key = { it.id }) { note ->
                        NoteCard(note, onDelete = { actions.delete(note.id) }, Modifier.widthIn(max = MaxContentWidth).animateItem())
                    }
                }
            }
        }
    }
}

@Composable
private fun NewNote(state: NotesUiState, actions: NotesActions) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedTextField(
            value = state.draft,
            onValueChange = actions::setDraft,
            placeholder = { Text(stringResource(R.string.new_note)) },
            minLines = 2,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            modifier = Modifier.fillMaxWidth(),
        )
        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterEnd) {
            PrimaryButton(stringResource(R.string.add_note), actions::add, enabled = state.canAdd)
        }
    }
}

@Composable
private fun NoteCard(note: Note, onDelete: () -> Unit, modifier: Modifier = Modifier) {
    RentalsCard(modifier.fillMaxWidth(), padding = PaddingValues(start = 16.dp, top = 12.dp, bottom = 12.dp, end = 4.dp), spacing = 4) {
        Row(verticalAlignment = Alignment.Top) {
            Column(Modifier.weight(1f).padding(top = 4.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(note.body, style = MaterialTheme.typography.bodyLarge)
                when (val pending = note.pending) {
                    null -> Hint(Dates.moment(note.createdAt, currentLocale))
                    Pending.Waiting -> Hint(stringResource(R.string.waiting_to_send))
                    is Pending.Refused -> ErrorText(
                        stringResource(R.string.not_saved, pending.message.takeIf { it.isNotEmpty() }?.let { serverText(it) } ?: stringResource(R.string.not_saved_unknown)),
                    )
                }
            }
            IconButton(onClick = onDelete) { LineIcon(RentalsIcons.trash, stringResource(R.string.delete_note), tint = RentalsTheme.colors.muted, size = 20.dp) }
        }
    }
}
