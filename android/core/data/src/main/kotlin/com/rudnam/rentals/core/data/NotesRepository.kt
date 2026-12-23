package com.rudnam.rentals.core.data

import com.rudnam.rentals.core.common.RentalsDispatchers
import com.rudnam.rentals.core.common.Dispatcher
import com.rudnam.rentals.core.database.NotesDao
import com.rudnam.rentals.core.database.OutboxEntity
import com.rudnam.rentals.core.database.asEntity
import com.rudnam.rentals.core.database.asModel
import com.rudnam.rentals.core.database.asNote
import com.rudnam.rentals.core.model.Note
import com.rudnam.rentals.core.network.RentalsNetwork
import com.rudnam.rentals.core.network.model.asModel
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.time.Clock
import javax.inject.Inject
import javax.inject.Singleton

/**
 * The notes, the example feature. Offline first: the list is the phone's
 * copy, and adding or deleting changes it at once. The change waits in the
 * outbox and goes to the server in the order it was made, now if it can,
 * else once there's a connection ([OutboxWorker]).
 */
interface NotesRepository {
    /** Newest first: the server's notes as last fetched, with the outbox's changes made on them. */
    val notes: Flow<List<Note>>

    /** Sends what's waiting, then fetches the list again. */
    suspend fun refresh(): Outcome<Unit>

    suspend fun add(body: String)

    /** A note waiting to be sent (negative [id]) just leaves the outbox. */
    suspend fun delete(id: Long)

    /** Sends the outbox, oldest first; stops at the first change that can't go yet. */
    suspend fun sendPending(): Outcome<Unit>
}

@Singleton
internal class OfflineFirstNotesRepository @Inject constructor(
    private val network: RentalsNetwork,
    private val dao: NotesDao,
    private val scheduler: OutboxScheduler,
    private val clock: Clock,
    @Dispatcher(RentalsDispatchers.IO) private val io: CoroutineDispatcher,
) : NotesRepository {
    // One send or fetch at a time: a list fetched while a note was on its way could leave it out.
    private val sync = Mutex()

    override val notes: Flow<List<Note>> = combine(dao.observeNotes(), dao.observeOutbox()) { saved, outbox ->
        val deleting = outbox.filter { it.action == OutboxEntity.DELETE }.mapTo(HashSet()) { it.noteId }
        val adding = outbox.filter { it.action == OutboxEntity.ADD }.map { it.asNote() }
        (adding + saved.filter { it.id !in deleting }.map { it.asModel() })
            .sortedWith(compareByDescending<Note> { it.createdAt }.thenByDescending { it.id })
    }

    override suspend fun refresh(): Outcome<Unit> {
        val sent = sendPending()
        if (sent !is Outcome.Done) return sent
        return sync.withLock {
            outcome(io) { dao.replaceNotes(network.notes().map { it.asModel().asEntity() }) }
        }
    }

    override suspend fun add(body: String) {
        dao.queue(OutboxEntity(action = OutboxEntity.ADD, body = body.trim(), createdAt = clock.millis()))
        send()
    }

    override suspend fun delete(id: Long) {
        if (id < 0) {
            // Sent meanwhile: the list shows it again under its new id, to delete from there.
            dao.unqueue(-id)
            return
        }
        dao.queue(OutboxEntity(action = OutboxEntity.DELETE, noteId = id, createdAt = clock.millis()))
        send()
    }

    /** Now if there's a connection; else the worker tries once there is. */
    private suspend fun send() {
        if (sendPending() == Outcome.Offline) scheduler.schedule()
    }

    override suspend fun sendPending(): Outcome<Unit> = sync.withLock {
        for (change in dao.outbox().filter { it.error == null }) {
            val result = when (change.action) {
                OutboxEntity.ADD -> outcome(io) {
                    val saved = network.createNote(change.body).asModel()
                    // Deleted on the phone while it was on its way: deleted on the server too.
                    if (!dao.added(change.seq, saved.asEntity())) network.deleteNote(saved.id)
                }
                else -> {
                    val id = change.noteId ?: continue
                    when (val o = outcome(io) { network.deleteNote(id) }) {
                        // Gone already (deleted elsewhere): that's what was asked.
                        is Outcome.Refused -> if (o.status == 404) Outcome.Done(Unit) else o
                        else -> o
                    }.also { if (it is Outcome.Done) dao.deleted(change.seq, id) }
                }
            }
            when (result) {
                is Outcome.Done -> {}
                // It waits for the user: a new note shows why, and can be deleted. A refused
                // delete is dropped, and the note shows again.
                is Outcome.Refused ->
                    if (change.action == OutboxEntity.ADD) dao.refuse(change.seq, result.message) else dao.unqueue(change.seq)
                Outcome.Offline, Outcome.SignedOut -> return@withLock result
            }
        }
        Outcome.Done(Unit)
    }
}
