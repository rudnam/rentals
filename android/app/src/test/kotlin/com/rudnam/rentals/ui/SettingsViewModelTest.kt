package com.rudnam.rentals.ui

import com.rudnam.rentals.core.data.Outcome
import com.rudnam.rentals.core.datastore.Appearance
import com.rudnam.rentals.core.model.Me
import com.rudnam.rentals.core.testing.FakeUserRepository
import com.rudnam.rentals.core.testing.MainDispatcherRule
import com.rudnam.rentals.core.testing.TestPreferences
import com.rudnam.rentals.ui.settings.SettingsViewModel
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

class SettingsViewModelTest {
    @get:Rule
    val main = MainDispatcherRule()

    private val user = FakeUserRepository()

    private fun viewModel() = SettingsViewModel(user, TestPreferences.repository())

    @Test
    fun `the appearance is kept`() = runTest {
        val vm = viewModel()
        backgroundScope.launch(main.dispatcher) { vm.state.collect {} }
        vm.setAppearance(Appearance.Dark)
        assertEquals(Appearance.Dark, vm.state.value.appearance)
    }

    @Test
    fun `deleting asks for the password, and a wrong one keeps the dialog open with why`() = runTest {
        val vm = viewModel()
        backgroundScope.launch(main.dispatcher) { vm.state.collect {} }
        vm.askToDelete()
        user.next = Outcome.Refused("the password is incorrect")
        vm.delete("nope")
        assertTrue(vm.state.value.deleting)
        assertEquals(Outcome.Refused("the password is incorrect"), vm.state.value.problem)

        user.next = Outcome.Done(Unit)
        vm.delete("correct horse")
        assertEquals("correct horse" to null, user.deletedWith)
        assertFalse(vm.state.value.deleting)
        assertNull(vm.state.value.me)
    }

    @Test
    fun `an account without a password is deleted with its email typed out`() = runTest {
        user.meFlow.value = Me("ada@example.com", hasPassword = false)
        val vm = viewModel()
        backgroundScope.launch(main.dispatcher) { vm.state.collect {} }
        vm.askToDelete()
        vm.delete(" ada@example.com ")
        assertEquals(null to "ada@example.com", user.deletedWith)
    }
}
