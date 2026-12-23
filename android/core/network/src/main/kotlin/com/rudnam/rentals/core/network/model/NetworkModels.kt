package com.rudnam.rentals.core.network.model

import com.rudnam.rentals.core.model.ChangelogEntry
import com.rudnam.rentals.core.model.Me
import com.rudnam.rentals.core.model.Note
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import java.time.OffsetDateTime

// The server's JSON, as the Go handlers write it (web/src/api.ts has the same shapes).
// Unknown fields are ignored, so the server can add some without breaking this build.

@Serializable
data class NetworkError(val error: String = "")

@Serializable
data class NetworkMe(
    val email: String,
    @SerialName("has_password") val hasPassword: Boolean = true,
    @SerialName("confirm_email") val confirmEmail: Boolean = false,
    val demo: Boolean = false,
    /** A new session's token, given to the app only. */
    val token: String? = null,
)

fun NetworkMe.asModel() = Me(email, hasPassword, confirmEmail, demo)

@Serializable
data class NetworkAuthOptions(val google: Boolean = false, val demo: Boolean = false, val reset: Boolean = false)

@Serializable
data class NetworkCredentials(val email: String, val password: String)

@Serializable
data class NetworkDemo(val tz: String)

@Serializable
data class NetworkAppCode(val code: String, val verifier: String)

/** DELETE /api/me: the password, or for an account without one, the email (explicitNulls is off, so only one is sent). */
@Serializable
data class NetworkDeleteAccount(val password: String? = null, val email: String? = null)

@Serializable
data class NetworkNote(
    val id: Long,
    val body: String,
    @SerialName("created_at") val createdAt: String,
)

// Go writes times as RFC 3339 with an offset, which older Androids' Instant.parse refuses.
fun NetworkNote.asModel() = Note(id, body, OffsetDateTime.parse(createdAt).toInstant())

@Serializable
data class NetworkNoteInput(val body: String)

@Serializable
data class NetworkChangelogEntry(
    val version: Int,
    @SerialName("version_name") val versionName: String = "",
    val en: List<String> = emptyList(),
    val ja: List<String> = emptyList(),
)

fun NetworkChangelogEntry.asModel() = ChangelogEntry(version, versionName, en, ja)

@Serializable
data class NetworkApk(
    val url: String,
    val size: Long = 0,
    val version: Int? = null,
    @SerialName("version_name") val versionName: String? = null,
    val changelog: List<NetworkChangelogEntry> = emptyList(),
)

@Serializable
data class NetworkDownloads(val android: NetworkApk? = null)
