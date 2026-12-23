package com.rudnam.rentals.core.network

import androidx.core.os.LocaleListCompat
import com.rudnam.rentals.core.datastore.SessionStore
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import kotlinx.serialization.json.Json
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Response
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.util.concurrent.TimeUnit
import javax.inject.Inject
import javax.inject.Singleton

/** The server the app talks to (rentals.server in android/gradle.properties). */
@Singleton
class Server @Inject constructor() {
    val base: String = BuildConfig.SERVER

    /** A path the server gave, e.g. /download/rentals.apk, as a full address. */
    fun resolve(path: String): String = if (path.startsWith("http")) path else base + path
}

/**
 * Signs every request in as the app (internal/account/app.go): X-App-Client,
 * so signing in answers with a token rather than a cookie, and that token as
 * a bearer token. Accept-Language is the app's language, which the server
 * writes emails and demo data in. A 401 on a request made with a session
 * means it has ended: it's forgotten, and the call fails with [SignedOutException].
 */
class AuthInterceptor(
    private val session: SessionStore,
    private val language: () -> LocaleListCompat,
) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request().newBuilder()
            .header("X-App-Client", "android")
            .header("Accept", "application/json")
            .header("Accept-Language", language().toLanguageTags().ifEmpty { "en" })
        val token = session.currentToken()
        token?.let { request.header("Authorization", "Bearer $it") }
        val response = chain.proceed(request.build())
        // Only a request made with a session can find it ended: a wrong password is a 401 too.
        if (response.code == 401 && token != null) {
            response.close()
            session.clear()
            throw SignedOutException()
        }
        return response
    }
}

@Module
@InstallIn(SingletonComponent::class)
internal object NetworkModule {
    @Provides
    @Singleton
    fun json(): Json = Json {
        ignoreUnknownKeys = true
        explicitNulls = false
        coerceInputValues = true
        encodeDefaults = true
    }

    @Provides
    @Singleton
    fun okHttp(session: SessionStore): OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        // The app's language: the phone's, or the one picked for this app in Android's settings.
        .addInterceptor(AuthInterceptor(session) { LocaleListCompat.getAdjustedDefault() })
        .build()

    @Provides
    @Singleton
    fun retrofit(client: OkHttpClient, json: Json): Retrofit = Retrofit.Builder()
        .baseUrl(BuildConfig.SERVER + "/")
        .client(client)
        .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
        .build()
}
