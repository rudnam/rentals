package com.rudnam.rentals.core.datastore

import android.content.Context
import androidx.core.content.edit
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class SessionStoreTest {
    private val context: Context = ApplicationProvider.getApplicationContext()

    /** Robolectric has no Android Keystore: a reversible stand-in that still changes what's written. */
    private val cipher = object : TokenCipher {
        override fun seal(plain: String) = "sealed:" + plain.reversed()
        override fun open(sealed: String) = sealed.removePrefix("sealed:").takeIf { it != sealed }?.reversed()
    }

    @Test
    fun `the token is kept sealed, and read back after a restart`() = runTest {
        val store = EncryptedSessionStore(context, cipher)
        assertNull(store.currentToken())
        store.save("t0k3n")
        assertEquals("t0k3n", store.token.first())
        // Not kept in the clear.
        assertEquals("sealed:n3k0t", context.getSharedPreferences("session", Context.MODE_PRIVATE).getString("token", null))
        assertEquals("t0k3n", EncryptedSessionStore(context, cipher).currentToken())
    }

    @Test
    fun `signing out forgets it, and Google's secret is taken once`() = runTest {
        val store = EncryptedSessionStore(context, cipher)
        store.save("new")
        store.clear()
        assertNull(store.token.first())
        assertNull(EncryptedSessionStore(context, cipher).currentToken())
        store.keepGoogleVerifier("v3r1f13r")
        assertEquals("v3r1f13r", store.takeGoogleVerifier())
        assertNull(store.takeGoogleVerifier())
    }

    @Test
    fun `a token that can't be opened (restored to another phone) is no session`() {
        context.getSharedPreferences("session", Context.MODE_PRIVATE).edit { putString("token", "garbage") }
        assertNull(EncryptedSessionStore(context, cipher).currentToken())
    }
}
