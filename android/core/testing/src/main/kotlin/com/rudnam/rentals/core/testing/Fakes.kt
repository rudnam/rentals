package com.rudnam.rentals.core.testing

import com.rudnam.rentals.core.data.AuthRepository
import com.rudnam.rentals.core.data.GoogleResult
import com.rudnam.rentals.core.data.GoogleReturn
import com.rudnam.rentals.core.data.NotesRepository
import com.rudnam.rentals.core.data.Outcome
import com.rudnam.rentals.core.data.UpdateRepository
import com.rudnam.rentals.core.data.UserRepository
import com.rudnam.rentals.core.datastore.SessionStore
import com.rudnam.rentals.core.model.AppUpdate
import com.rudnam.rentals.core.model.AuthOptions
import com.rudnam.rentals.core.model.Me
import com.rudnam.rentals.core.model.Note
import com.rudnam.rentals.core.model.Pending
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import java.time.Instant

/**
 * In-memory stand-ins for the repositories, for ViewModel and screen tests.
 * [next] is what the next call answers (Offline, a refusal) instead of Done.
 */
class FakeAuthRepository(var options: AuthOptions = AuthOptions(google = true, demo = true, reset = true)) : AuthRepository {
    var next: Outcome<Unit> = Outcome.Done(Unit)
    val signedIn = mutableListOf<String>()

    override suspend fun options() = options
    override suspend fun signIn(email: String, password: String) = next.also { if (it is Outcome.Done) signedIn += email }
    override suspend fun signUp(email: String, password: String) = next.also { if (it is Outcome.Done) signedIn += email }
    override suspend fun startDemo() = next
    override fun googleSignInUrl() = "https://rentals.example/api/auth/google?app_challenge=x"
    override suspend fun finishGoogle(back: GoogleReturn): GoogleResult =
        if (back.code != null) GoogleResult.SignedIn else GoogleResult.Failed(back.error ?: "failed")
    override fun websiteUrl() = "https://rentals.example/app/"
}

class FakeUserRepository(me: Me? = Me("ada@example.com")) : UserRepository {
    val meFlow = MutableStateFlow(me)
    var next: Outcome<Unit> = Outcome.Done(Unit)
    var signedOut = false
    var deletedWith: Pair<String?, String?>? = null

    override val me: Flow<Me?> = meFlow
    override suspend fun refreshMe(): Outcome<Me> = meFlow.value?.let { Outcome.Done(it) } ?: Outcome.SignedOut
    override suspend fun signOut() {
        signedOut = true
        meFlow.value = null
    }
    override suspend fun resendConfirmation() = next
    override suspend fun deleteAccount(password: String?, email: String?) = next.also {
        if (it is Outcome.Done) {
            deletedWith = password to email
            meFlow.value = null
        }
    }
}

class FakeUpdateRepository(var update: AppUpdate? = null) : UpdateRepository {
    var checks = 0
    var skipped = 0

    override suspend fun check(): AppUpdate? = update.also { checks++ }?.takeIf { it.versionCode > skipped }
    override suspend fun later(update: AppUpdate) {
        skipped = update.versionCode
    }
}

class FakeNotesRepository(notes: List<Note> = Samples.notes) : NotesRepository {
    val list = MutableStateFlow(notes)
    var next: Outcome<Unit> = Outcome.Done(Unit)
    var refreshes = 0

    override val notes: Flow<List<Note>> = list
    override suspend fun refresh() = next.also { refreshes++ }
    override suspend fun add(body: String) {
        list.value = listOf(Note(-(list.value.size + 1L), body.trim(), Instant.parse("2026-11-20T10:00:00Z"), Pending.Waiting)) + list.value
    }
    override suspend fun delete(id: Long) {
        list.value = list.value.filter { it.id != id }
    }
    override suspend fun sendPending() = next
}

/** A session in memory. */
class FakeSessionStore(token: String? = "tok") : SessionStore {
    override val token = MutableStateFlow(token)
    private var verifier: String? = null

    override fun currentToken() = token.value
    override fun save(token: String) {
        this.token.value = token
    }
    override fun clear() {
        token.value = null
    }
    override fun keepGoogleVerifier(verifier: String) {
        this.verifier = verifier
    }
    override fun takeGoogleVerifier(): String? = verifier.also { verifier = null }
}
