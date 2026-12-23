package com.rudnam.rentals.core.data

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.pm.PackageInfoCompat
import com.rudnam.rentals.core.common.RentalsDispatchers
import com.rudnam.rentals.core.common.ApplicationScope
import com.rudnam.rentals.core.common.Dispatcher
import com.rudnam.rentals.core.database.NotesDao
import com.rudnam.rentals.core.datastore.SessionStore
import com.rudnam.rentals.core.datastore.UserPreferencesRepository
import com.rudnam.rentals.core.model.AppUpdate
import com.rudnam.rentals.core.model.Me
import com.rudnam.rentals.core.network.RentalsNetwork
import com.rudnam.rentals.core.network.Server
import com.rudnam.rentals.core.network.model.asModel
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import javax.inject.Inject
import javax.inject.Singleton

/** Who's signed in, signing out, and the account itself. */
interface UserRepository {
    /** As the server last said, kept on the phone; null when signed out. */
    val me: Flow<Me?>

    suspend fun refreshMe(): Outcome<Me>

    /** Signs out here and on the server (if it can be reached); the phone's copy goes with it. */
    suspend fun signOut()

    /** Emails the link to confirm the address again. */
    suspend fun resendConfirmation(): Outcome<Unit>

    /**
     * Deletes the account and everything in it, confirmed with its [password],
     * or for an account without one, its email typed out; then signs out here.
     */
    suspend fun deleteAccount(password: String?, email: String?): Outcome<Unit>
}

@Singleton
internal class ServerUserRepository @Inject constructor(
    private val network: RentalsNetwork,
    private val session: SessionStore,
    private val preferences: UserPreferencesRepository,
    private val notes: NotesDao,
    @ApplicationScope private val scope: CoroutineScope,
    @Dispatcher(RentalsDispatchers.IO) private val io: CoroutineDispatcher,
) : UserRepository {
    override val me: Flow<Me?> = preferences.me

    override suspend fun refreshMe() = outcome(io) { network.me().asModel() }.also {
        if (it is Outcome.Done) preferences.setMe(it.value)
    }

    override suspend fun signOut() {
        // The server forgets the session, if it can be reached in a few seconds; the phone forgets it anyway.
        if (session.currentToken() != null) {
            val ending = scope.launch(io) { runCatching { network.logout() } }
            withTimeoutOrNull(3_000) { ending.join() }
        }
        session.clear()
        forget()
    }

    override suspend fun resendConfirmation() = outcome(io) { network.resendConfirmation() }

    override suspend fun deleteAccount(password: String?, email: String?) = outcome(io) { network.deleteMe(password, email) }.also {
        if (it is Outcome.Done) {
            session.clear()
            forget()
        }
    }

    /** What one person saw isn't the next one's (also when the server ends the session). */
    private suspend fun forget() = withContext(io) {
        notes.clear()
        preferences.setMe(null)
    }
}

/**
 * Whether there's a newer build than this one: the server's (GET /api/downloads
 * reads the APK's versionCode), or for a copy from the Play Store, Play's
 * ([PlayStoreUpdates]). "Later" hides an update until a newer one.
 */
interface UpdateRepository {
    suspend fun check(): AppUpdate?

    suspend fun later(update: AppUpdate)
}

@Singleton
internal class ServerUpdateRepository @Inject constructor(
    @ApplicationContext private val context: Context,
    private val network: RentalsNetwork,
    private val preferences: UserPreferencesRepository,
    private val server: Server,
    private val play: PlayStoreUpdates,
    @Dispatcher(RentalsDispatchers.IO) private val io: CoroutineDispatcher,
) : UpdateRepository {
    override suspend fun check(): AppUpdate? = withContext(io) {
        val installed = installedVersion()
        val skipped = preferences.preferences.first().updateLaterVersion
        // Offline, or a server that offers no APK: no update, and the next check will tell.
        val apk = (outcome(io) { network.downloads(since = installed) } as? Outcome.Done)?.value?.android
        if (installer() == PLAY_STORE) {
            // Play installs its own build; the server's list only says what changed.
            val fromPlay = play.available(skipped) ?: return@withContext null
            val notes = apk?.changelog.orEmpty().filter { it.version in (installed + 1)..fromPlay.versionCode }
            val name = fromPlay.name.ifEmpty { apk?.versionName.takeIf { apk?.version == fromPlay.versionCode }.orEmpty() }
            return@withContext fromPlay.copy(name = name, changelog = notes.map { it.asModel() })
        }
        val offered = apk?.version ?: return@withContext null
        if (offered <= installed || offered <= skipped) return@withContext null
        AppUpdate(offered, apk.versionName.orEmpty(), server.resolve(apk.url), changelog = apk.changelog.filter { it.version > installed }.map { it.asModel() })
    }

    override suspend fun later(update: AppUpdate) = preferences.updateLater(update.versionCode)

    private fun installedVersion(): Int =
        PackageInfoCompat.getLongVersionCode(context.packageManager.getPackageInfo(context.packageName, 0)).toInt()

    @Suppress("DEPRECATION")
    private fun installer(): String? = try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            context.packageManager.getInstallSourceInfo(context.packageName).installingPackageName
        } else {
            context.packageManager.getInstallerPackageName(context.packageName)
        }
    } catch (e: PackageManager.NameNotFoundException) {
        null
    }

    private companion object {
        const val PLAY_STORE = "com.android.vending"
    }
}
