package com.rudnam.rentals.core.testing

import com.rudnam.rentals.core.model.Note
import com.rudnam.rentals.core.model.Pending
import java.time.Instant

/** Sample data for tests and screenshots, in English. */
object Samples {
    val notes = listOf(
        Note(-1, "Call the plumber about the kitchen tap", Instant.parse("2026-11-19T09:30:00Z"), Pending.Waiting),
        Note(3, "Ideas for the weekend: the coast walk, or the market and a long lunch", Instant.parse("2026-11-18T18:12:00Z")),
        Note(2, "Book the dentist for December", Instant.parse("2026-11-17T08:05:00Z")),
        Note(1, "Buy oat milk, coffee beans and lemons", Instant.parse("2026-11-16T12:45:00Z")),
    )

    /** Notes in Japanese, for the Japanese screenshots. */
    val notesJa = listOf(
        Note(-1, "キッチンの蛇口のことで水道屋さんに電話する", Instant.parse("2026-11-19T09:30:00Z"), Pending.Waiting),
        Note(3, "週末の予定: 海沿いの散歩か、市場に行ってゆっくりランチ", Instant.parse("2026-11-18T18:12:00Z")),
        Note(2, "12月の歯医者を予約する", Instant.parse("2026-11-17T08:05:00Z")),
        Note(1, "オーツミルク、コーヒー豆、レモンを買う", Instant.parse("2026-11-16T12:45:00Z")),
    )
}
