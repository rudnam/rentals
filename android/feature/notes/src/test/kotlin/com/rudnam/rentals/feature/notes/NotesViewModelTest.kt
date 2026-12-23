package com.rudnam.rentals.feature.notes

import com.rudnam.rentals.core.data.Outcome
import com.rudnam.rentals.core.model.MAX_NOTE_LENGTH
import com.rudnam.rentals.core.testing.FakeNotesRepository
import com.rudnam.rentals.core.testing.MainDispatcherRule
import com.rudnam.rentals.core.testing.Samples
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

class NotesViewModelTest {
    @get:Rule
    val main = MainDispatcherRule()

    @Test
    fun `adds a note, clearing the box, and deletes one`() = runTest {
        val repo = FakeNotesRepository()
        val vm = NotesViewModel(repo)
        backgroundScope.launch(main.dispatcher) { vm.state.collect {} }
        assertFalse(vm.state.value.canAdd)
        vm.setDraft("  Water the plants ")
        vm.add()
        assertEquals("Water the plants", vm.state.value.notes.first().body)
        assertEquals("", vm.state.value.draft)
        vm.delete(Samples.notes[1].id)
        assertTrue(vm.state.value.notes.none { it.id == Samples.notes[1].id })
    }

    @Test
    fun `an empty list loads until the first fetch answers, and offline says so`() = runTest {
        val repo = FakeNotesRepository(emptyList()).apply { next = Outcome.Offline }
        val vm = NotesViewModel(repo)
        backgroundScope.launch(main.dispatcher) { vm.state.collect {} }
        assertFalse(vm.state.value.loading)
        assertEquals(Outcome.Offline, vm.state.value.problem)
        repo.next = Outcome.Done(Unit)
        vm.refresh()
        assertNull(vm.state.value.problem)
        assertFalse(vm.state.value.refreshing)
        assertEquals(2, repo.refreshes)
    }

    @Test
    fun `a note is never longer than the server takes`() = runTest {
        val vm = NotesViewModel(FakeNotesRepository())
        backgroundScope.launch(main.dispatcher) { vm.state.collect {} }
        vm.setDraft("x".repeat(MAX_NOTE_LENGTH + 5))
        assertEquals(MAX_NOTE_LENGTH, vm.state.value.draft.length)
    }
}
