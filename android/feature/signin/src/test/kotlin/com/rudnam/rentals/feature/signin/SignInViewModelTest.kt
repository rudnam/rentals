package com.rudnam.rentals.feature.signin

import androidx.lifecycle.SavedStateHandle
import androidx.navigation.testing.invoke
import com.rudnam.rentals.core.data.GoogleReturn
import com.rudnam.rentals.core.data.GoogleReturns
import com.rudnam.rentals.core.data.Outcome
import com.rudnam.rentals.core.testing.FakeAuthRepository
import com.rudnam.rentals.core.testing.MainDispatcherRule
import com.rudnam.rentals.feature.signin.navigation.SignInRoute
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class SignInViewModelTest {
    @get:Rule
    val main = MainDispatcherRule()

    private val auth = FakeAuthRepository()
    private val google = GoogleReturns()

    private fun viewModel(mode: String = "sign-in") = SignInViewModel(SavedStateHandle(SignInRoute(mode)), auth, google)

    @Test
    fun `signs in with email and password`() = runTest {
        val vm = viewModel()
        assertTrue(vm.state.value.options.google)
        vm.setEmail("ada@example.com")
        assertFalse(vm.state.value.ready)
        vm.setPassword("correct horse")
        vm.submit()
        assertEquals(listOf("ada@example.com"), auth.signedIn)
        assertEquals("", vm.state.value.password)
        assertFalse(vm.state.value.busy)
    }

    @Test
    fun `a refusal is shown in the server's words, and the password kept to fix`() = runTest {
        auth.next = Outcome.Refused("email or password is incorrect", 401)
        val vm = viewModel()
        vm.setEmail("ada@example.com")
        vm.setPassword("nope")
        vm.submit()
        assertEquals(SignInNotice.Problem(Outcome.Refused("email or password is incorrect", 401)), vm.state.value.notice)
        assertEquals("nope", vm.state.value.password)
        assertFalse(vm.state.value.busy)
    }

    @Test
    fun `leaving a demo opens on creating an account, and switching clears the notice`() = runTest {
        auth.next = Outcome.Offline
        val vm = viewModel("sign-up")
        assertEquals(SignInMode.SignUp, vm.state.value.mode)
        vm.setEmail("ada@example.com")
        vm.setPassword("long enough password")
        vm.submit()
        assertEquals(SignInNotice.Problem(Outcome.Offline), vm.state.value.notice)
        vm.setMode(SignInMode.SignIn)
        assertNull(vm.state.value.notice)
    }

    @Test
    fun `a demo that can't start says why`() = runTest {
        auth.next = Outcome.Offline
        val vm = viewModel()
        vm.startDemo()
        assertFalse(vm.state.value.startingDemo)
        assertEquals(SignInNotice.Problem(Outcome.Offline), vm.state.value.notice)
    }

    @Test
    fun `google coming back finishes sign-in, or says why not`() = runTest {
        val vm = viewModel()
        google.send(GoogleReturn(code = null, error = "cancelled"))
        assertEquals(SignInNotice.Google("cancelled"), vm.state.value.notice)
        google.send(GoogleReturn(code = "abc", error = null))
        assertNull(vm.state.value.notice)
        assertNull(google.pending.value)
    }
}
