package com.rudnam.rentals.core.network

import com.rudnam.rentals.core.network.model.NetworkAppCode
import com.rudnam.rentals.core.network.model.NetworkAuthOptions
import com.rudnam.rentals.core.network.model.NetworkCredentials
import com.rudnam.rentals.core.network.model.NetworkDeleteAccount
import com.rudnam.rentals.core.network.model.NetworkDemo
import com.rudnam.rentals.core.network.model.NetworkDownloads
import com.rudnam.rentals.core.network.model.NetworkError
import com.rudnam.rentals.core.network.model.NetworkMe
import com.rudnam.rentals.core.network.model.NetworkNote
import com.rudnam.rentals.core.network.model.NetworkNoteInput
import kotlinx.serialization.json.Json
import retrofit2.HttpException
import retrofit2.Response
import retrofit2.Retrofit
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.HTTP
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query
import javax.inject.Inject
import javax.inject.Singleton

/** The session has ended (a 401 on a signed-in request): the app goes back to signing in. */
class SignedOutException : java.io.IOException("Not signed in")

/**
 * The server said no; [message] is its words for the user (internal/httpx).
 * [fromProxy]: the answer had no words of the server's, so it came from a
 * proxy in front of it (a server that's down or restarting).
 */
class ApiException(val status: Int, override val message: String, val fromProxy: Boolean = false) : Exception(message)

/** The API table in the repository's README.md: what the app uses. Paths as the website calls them (web/src/api.ts). */
internal interface RentalsApi {
    @GET("api/me") suspend fun me(): NetworkMe
    @HTTP(method = "DELETE", path = "api/me", hasBody = true) suspend fun deleteMe(@Body body: NetworkDeleteAccount): Response<Unit>
    @GET("api/auth/options") suspend fun authOptions(): NetworkAuthOptions
    @POST("api/login") suspend fun login(@Body body: NetworkCredentials): NetworkMe
    @POST("api/signup") suspend fun signup(@Body body: NetworkCredentials): NetworkMe
    @POST("api/demo") suspend fun demo(@Body body: NetworkDemo): NetworkMe
    @POST("api/auth/app-token") suspend fun appToken(@Body body: NetworkAppCode): NetworkMe
    @POST("api/logout") suspend fun logout(): Response<Unit>
    @POST("api/verify-email") suspend fun resendConfirmation(): Response<Unit>
    @GET("api/downloads") suspend fun downloads(@Query("since") since: Int?): NetworkDownloads

    @GET("api/notes") suspend fun notes(): List<NetworkNote>
    @POST("api/notes") suspend fun createNote(@Body body: NetworkNoteInput): NetworkNote
    @DELETE("api/notes/{id}") suspend fun deleteNote(@Path("id") id: Long): Response<Unit>
}

/**
 * The API for the repositories. Every call fails with [ApiException] when
 * the server refuses (its message is for the user), an IOException when it
 * can't be reached, and [SignedOutException] when the session has ended.
 */
@Singleton
class RentalsNetwork @Inject constructor(retrofit: Retrofit, private val json: Json) {
    private val api = retrofit.create(RentalsApi::class.java)

    suspend fun me() = call { api.me() }
    /** Deletes the account: [password], or for an account without one, its [email] typed out. */
    suspend fun deleteMe(password: String?, email: String?) = call { api.deleteMe(NetworkDeleteAccount(password, email)).orThrow() }
    suspend fun authOptions() = call { api.authOptions() }
    suspend fun login(email: String, password: String) = call { api.login(NetworkCredentials(email, password)) }
    suspend fun signup(email: String, password: String) = call { api.signup(NetworkCredentials(email, password)) }
    suspend fun startDemo(zone: String) = call { api.demo(NetworkDemo(zone)) }
    suspend fun appToken(code: String, verifier: String) = call { api.appToken(NetworkAppCode(code, verifier)) }
    suspend fun logout() = call { api.logout().orThrow() }
    suspend fun resendConfirmation() = call { api.resendConfirmation().orThrow() }
    suspend fun downloads(since: Int? = null) = call { api.downloads(since) }

    suspend fun notes() = call { api.notes() }
    suspend fun createNote(body: String) = call { api.createNote(NetworkNoteInput(body)) }
    suspend fun deleteNote(id: Long) = call { api.deleteNote(id).orThrow() }

    private fun Response<Unit>.orThrow() {
        if (!isSuccessful) throw HttpException(this)
    }

    /** A refusal becomes an [ApiException] with the server's message for the user. */
    private suspend fun <T> call(block: suspend () -> T): T = try {
        block()
    } catch (e: HttpException) {
        val body = e.response()?.errorBody()?.string().orEmpty()
        val message = runCatching { json.decodeFromString<NetworkError>(body).error }.getOrNull().orEmpty()
        throw ApiException(e.code(), message.ifEmpty { e.message() }, fromProxy = message.isEmpty())
    }
}
