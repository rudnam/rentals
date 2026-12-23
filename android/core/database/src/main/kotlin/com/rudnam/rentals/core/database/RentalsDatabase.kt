package com.rudnam.rentals.core.database

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.Transaction
import androidx.room.Upsert
import com.rudnam.rentals.core.model.Note
import com.rudnam.rentals.core.model.Pending
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import kotlinx.coroutines.flow.Flow
import java.time.Instant
import javax.inject.Singleton

/** A note as the server last sent it. */
@Entity(tableName = "notes")
data class NoteEntity(
    @PrimaryKey val id: Long,
    val body: String,
    /** Milliseconds since 1970. */
    val createdAt: Long,
)

fun NoteEntity.asModel() = Note(id, body, Instant.ofEpochMilli(createdAt))

fun Note.asEntity() = NoteEntity(id, body, createdAt.toEpochMilli())

/**
 * A change made on the phone that the server doesn't have yet (the outbox):
 * kept until it's sent (core:data's OutboxWorker), oldest first, and shown
 * meanwhile. [action] is [ADD] (a new note, [body]) or [DELETE] (note [noteId]).
 */
@Entity(tableName = "outbox")
data class OutboxEntity(
    /** The order they were made in; a new note shows as -[seq] until the server gives it an id. */
    @PrimaryKey(autoGenerate = true) val seq: Long = 0,
    val action: String,
    val noteId: Long? = null,
    val body: String = "",
    val createdAt: Long,
    /** Why the server refused it, if it did: then it waits for the user. */
    val error: String? = null,
) {
    companion object {
        const val ADD = "add"
        const val DELETE = "delete"
    }
}

/** A new note waiting in the outbox, as the list shows it. */
fun OutboxEntity.asNote() = Note(-seq, body, Instant.ofEpochMilli(createdAt), error?.let { Pending.Refused(it) } ?: Pending.Waiting)

@Dao
interface NotesDao {
    @Query("SELECT * FROM notes ORDER BY createdAt DESC, id DESC")
    fun observeNotes(): Flow<List<NoteEntity>>

    @Query("SELECT * FROM outbox ORDER BY seq")
    fun observeOutbox(): Flow<List<OutboxEntity>>

    /** Everything waiting, oldest first: the order it's sent in. */
    @Query("SELECT * FROM outbox ORDER BY seq")
    suspend fun outbox(): List<OutboxEntity>

    @Insert
    suspend fun queue(change: OutboxEntity): Long

    @Query("UPDATE outbox SET error = :error WHERE seq = :seq")
    suspend fun refuse(seq: Long, error: String)

    /** Returns 0 if it wasn't there (sent meanwhile). */
    @Query("DELETE FROM outbox WHERE seq = :seq")
    suspend fun unqueue(seq: Long): Int

    @Upsert
    suspend fun upsert(note: NoteEntity)

    @Query("DELETE FROM notes WHERE id = :id")
    suspend fun deleteNote(id: Long)

    @Query("DELETE FROM notes")
    suspend fun deleteNotes()

    @Insert
    suspend fun insertNotes(notes: List<NoteEntity>)

    /** The server's list, in place of the old one, in one step so the screen never sees it empty. */
    @Transaction
    suspend fun replaceNotes(notes: List<NoteEntity>) {
        deleteNotes()
        insertNotes(notes)
    }

    /**
     * A new note reached the server as [note]: it leaves the outbox and joins the list in one
     * step. False if it had been deleted on the phone while it was on its way.
     */
    @Transaction
    suspend fun added(seq: Long, note: NoteEntity): Boolean {
        if (unqueue(seq) == 0) return false
        upsert(note)
        return true
    }

    /** A delete reached the server (or the note was gone already). */
    @Transaction
    suspend fun deleted(seq: Long, id: Long) {
        unqueue(seq)
        deleteNote(id)
    }

    @Query("DELETE FROM outbox")
    suspend fun clearOutbox()

    /** Signing out: the next person starts from nothing. */
    @Transaction
    suspend fun clear() {
        deleteNotes()
        clearOutbox()
    }
}

@Database(entities = [NoteEntity::class, OutboxEntity::class], version = 1)
abstract class RentalsDatabase : RoomDatabase() {
    abstract fun notes(): NotesDao
}

@Module
@InstallIn(SingletonComponent::class)
object DatabaseModule {
    @Provides
    @Singleton
    fun database(@ApplicationContext context: Context): RentalsDatabase =
        Room.databaseBuilder(context, RentalsDatabase::class.java, "rentals.db").build()

    @Provides
    fun notes(db: RentalsDatabase): NotesDao = db.notes()
}
