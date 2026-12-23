package com.rudnam.rentals

import com.rudnam.rentals.core.model.AppUpdate
import com.rudnam.rentals.core.testing.FakeSessionStore
import com.rudnam.rentals.core.testing.FakeUpdateRepository
import com.rudnam.rentals.core.testing.FakeUserRepository
import com.rudnam.rentals.core.testing.MainDispatcherRule
import com.rudnam.rentals.core.testing.TestPreferences
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import java.time.Clock
import java.time.Instant
import java.time.ZoneId
import java.time.ZoneOffset

class MainActivityViewModelTest {
    @get:Rule
    val main = MainDispatcherRule()

    private val newer = AppUpdate(11, "1.0.11", "https://rentals.example/download/rentals.apk")
    private val updates = FakeUpdateRepository(newer)
    private val user = FakeUserRepository()
    private val clock = MovableClock()

    /** The stored session is read in the background, so it isn't known yet when the activity first resumes. */
    private val session = FakeSessionStore(token = null)

    private fun viewModel() = MainActivityViewModel(session, TestPreferences.repository(), user, updates, clock)

    @Test
    fun `a newer build is offered at launch, even though the first resume comes before the session is read`() = runTest {
        val vm = viewModel()
        backgroundScope.launch(main.dispatcher) { vm.shell.collect {} }
        backgroundScope.launch(main.dispatcher) { vm.uiState.collect {} }
        vm.resumed() // too early: nobody is known to be signed in yet
        assertNull(vm.shell.value.update)

        session.save("session")
        assertEquals(newer, vm.shell.value.update)
        assertEquals(1, updates.checks)
    }

    @Test
    fun `coming back checks again at most hourly, and Later hides the build`() = runTest {
        session.save("session")
        val vm = viewModel()
        backgroundScope.launch(main.dispatcher) { vm.shell.collect {} }
        backgroundScope.launch(main.dispatcher) { vm.uiState.collect {} }
        vm.resumed()
        assertEquals(1, updates.checks) // the launch check counts for this resume too

        clock.advance(30 * 60 * 1000)
        vm.resumed()
        assertEquals(1, updates.checks)

        vm.updateLater()
        assertNull(vm.shell.value.update)
        clock.advance(31 * 60 * 1000)
        vm.resumed()
        assertEquals(2, updates.checks)
        assertNull(vm.shell.value.update)
    }

    @Test
    fun `a session the server ended clears what the last person saw`() = runTest {
        session.save("session")
        val vm = viewModel()
        backgroundScope.launch(main.dispatcher) { vm.uiState.collect {} }
        session.clear()
        assertTrue(user.signedOut)
    }

    private class MovableClock(private var millis: Long = 1_763_000_000_000) : Clock() {
        fun advance(ms: Long) {
            millis += ms
        }
        override fun millis() = millis
        override fun instant(): Instant = Instant.ofEpochMilli(millis)
        override fun getZone(): ZoneId = ZoneOffset.UTC
        override fun withZone(zone: ZoneId?): Clock = this
    }
}
