package com.rudnam.rentals.core.data

import androidx.core.os.LocaleListCompat
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.rudnam.rentals.core.database.RentalsDatabase
import com.rudnam.rentals.core.model.Pending
import com.rudnam.rentals.core.network.RentalsNetwork
import com.rudnam.rentals.core.network.AuthInterceptor
import com.rudnam.rentals.core.testing.FakeSessionStore
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset

/** The notes against a mock server and an in-memory database: what's sent, what's kept, and the outbox offline. */
@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
class OfflineFirstNotesRepositoryTest {
    private val server = MockWebServer()
    private lateinit var db: RentalsDatabase
    private val session = FakeSessionStore()
    private val json = Json { ignoreUnknownKeys = true; explicitNulls = false; coerceInputValues = true; encodeDefaults = true }
    private val clock = Clock.fixed(Instant.parse("2026-11-20T10:00:00Z"), ZoneOffset.UTC)
    private var scheduled = 0
    private val scheduler = object : OutboxScheduler {
        override fun schedule() {
            scheduled++
        }
    }

    @Before
    fun setUp() {
        server.start()
        db = Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext(), RentalsDatabase::class.java).allowMainThreadQueries().build()
    }

    @After
    fun tearDown() {
        db.close()
        server.close()
    }

    private fun network(base: String): RentalsNetwork {
        val client = OkHttpClient.Builder().addInterceptor(AuthInterceptor(session) { LocaleListCompat.forLanguageTags("ja") }).build()
        val retrofit = Retrofit.Builder().baseUrl(base).client(client).addConverterFactory(json.asConverterFactory("application/json".toMediaType())).build()
        return RentalsNetwork(retrofit, json)
    }

    /** The notes, through the mock server, or [offline] through a port nothing listens on. */
    private fun repo(offline: Boolean = false) = OfflineFirstNotesRepository(
        network(if (offline) "http://127.0.0.1:1/" else server.url("/").toString()),
        db.notes(),
        scheduler,
        clock,
        UnconfinedTestDispatcher(),
    )

    private fun answer(code: Int = 200, body: String = "") = server.enqueue(MockResponse.Builder().code(code).body(body).build())

    private val list = """[
        {"id":2,"body":"Book the dentist","created_at":"2026-11-17T08:05:00.123456+09:00","new_field":1},
        {"id":1,"body":"Buy lemons","created_at":"2026-11-16T12:45:00Z"}
    ]"""

    @Test
    fun `the list is asked for as the app, kept, and still there offline`() = runTest {
        answer(body = list)
        assertEquals(Outcome.Done(Unit), repo().refresh())
        val request = server.takeRequest()
        assertEquals("/api/notes", request.url.encodedPath)
        assertEquals("Bearer tok", request.headers["Authorization"])
        assertEquals("android", request.headers["X-App-Client"])
        assertEquals("ja", request.headers["Accept-Language"])

        val offline = repo(offline = true)
        assertEquals(Outcome.Offline, offline.refresh())
        assertEquals(listOf("Book the dentist", "Buy lemons"), offline.notes.first().map { it.body })
        // Kept to the millisecond, the server's offset taken into account.
        assertEquals(Instant.parse("2026-11-16T23:05:00.123Z"), offline.notes.first()[0].createdAt)
    }

    @Test
    fun `a note added online goes out at once, trimmed, and is kept under the server's id`() = runTest {
        answer(201, """{"id":7,"body":"Water the plants","created_at":"2026-11-20T10:00:01Z"}""")
        val notes = repo()
        notes.add("  Water the plants ")
        val sent = server.takeRequest()
        assertEquals("POST", sent.method)
        assertEquals("""{"body":"Water the plants"}""", sent.body?.utf8())
        val kept = notes.notes.first().single()
        assertEquals(7L, kept.id)
        assertEquals(null, kept.pending)
        assertEquals(0, scheduled)
    }

    @Test
    fun `offline, a note waits in the outbox, shows at once, and goes when there's a connection`() = runTest {
        repo(offline = true).add("Water the plants")
        val waiting = repo(offline = true).notes.first().single()
        assertTrue(waiting.id < 0)
        assertEquals(Pending.Waiting, waiting.pending)
        assertEquals(1, scheduled)

        // Back online (OutboxWorker): sent, then the list fetched again.
        answer(201, """{"id":7,"body":"Water the plants","created_at":"2026-11-20T10:00:01Z"}""")
        answer(body = """[{"id":7,"body":"Water the plants","created_at":"2026-11-20T10:00:01Z"}]""")
        assertEquals(Outcome.Done(Unit), repo().refresh())
        assertEquals("POST", server.takeRequest().method)
        assertEquals("GET", server.takeRequest().method)
        assertEquals(listOf(7L), repo().notes.first().map { it.id })
    }

    @Test
    fun `a note deleted offline is gone at once, and its delete goes later, and already gone counts as done`() = runTest {
        answer(body = list)
        repo().refresh()
        server.takeRequest()
        repo(offline = true).delete(2)
        assertEquals(listOf(1L), repo(offline = true).notes.first().map { it.id })

        answer(404, """{"error":"no such note"}""")
        assertEquals(Outcome.Done(Unit), repo().sendPending())
        val sent = server.takeRequest()
        assertEquals("DELETE", sent.method)
        assertEquals("/api/notes/2", sent.url.encodedPath)
        assertEquals(listOf(1L), repo().notes.first().map { it.id })
        assertTrue(db.notes().outbox().isEmpty())
    }

    @Test
    fun `a note the server refuses waits with its reason, and deleting it sends nothing`() = runTest {
        answer(400, """{"error":"a note must be 1 to 10000 characters"}""")
        val notes = repo()
        notes.add("too long, say")
        server.takeRequest()
        val refused = notes.notes.first().single()
        assertEquals(Pending.Refused("a note must be 1 to 10000 characters"), refused.pending)
        // Not sent again on its own.
        assertEquals(Outcome.Done(Unit), notes.sendPending())
        notes.delete(refused.id)
        assertTrue(notes.notes.first().isEmpty())
        assertEquals(1, server.requestCount)
    }

    @Test
    fun `a session the server has ended stops the sending and signs out`() = runTest {
        repo(offline = true).add("Water the plants")
        answer(401, """{"error":"session expired; sign in again"}""")
        assertEquals(Outcome.SignedOut, repo().sendPending())
        assertEquals(null, session.currentToken())
    }
}
