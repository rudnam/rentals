package com.rudnam.rentals.core.model

import java.time.Instant

/**
 * A note: the example feature (internal/notes on the server). One added on
 * this phone that hasn't reached the server yet has a negative [id] and is
 * [pending].
 */
data class Note(
    val id: Long,
    val body: String,
    val createdAt: Instant,
    val pending: Pending? = null,
)

/** A change made on the phone that the server doesn't have yet. */
sealed interface Pending {
    /** It goes as soon as there's a connection. */
    data object Waiting : Pending

    /** The server said no, in [message]: it waits for the user, who can delete it. */
    data class Refused(val message: String) : Pending
}

/** The longest note the server takes (maxBodyLen in internal/notes). */
const val MAX_NOTE_LENGTH = 10_000
