package com.rudnam.rentals.core.ui

import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File
import java.time.Instant
import java.time.ZoneOffset
import java.util.Locale

class ServerTextTest {
    private val ja = Locale.JAPANESE

    @Test
    fun `known messages are translated, patterns too, and English starts with a capital`() {
        assertEquals("メモが見つかりません", ServerText.translate("no such note", ja))
        assertEquals("パスワードは10〜256文字にしてください", ServerText.translate("password must be 10 to 256 characters", ja))
        assertEquals("something new", ServerText.translate("something new", ja))
        assertEquals("No such note", ServerText.translate("no such note", Locale.ENGLISH))
    }

    /** The table is the website's (web/src/locales/ja.ts, jaServer): a message added there is added here. */
    @Test
    fun `the table is the website's`() {
        val source = File("../../../web/src/locales/ja.ts").readText()
        val block = source.substring(source.indexOf("export const jaServer")).substringBefore("\n} as const")
        val entry = Regex("""^\s*(['"])((?:\\.|(?!\1).)*)\1\s*:\s*\n?\s*(['"])((?:\\.|(?!\3).)*)\3,""", RegexOption.MULTILINE)
        val website = entry.findAll(block).associate { m ->
            m.groupValues[2].replace("\\'", "'").replace("\\\"", "\"") to m.groupValues[4].replace("\\'", "'").replace("\\\"", "\"")
        }
        assertEquals(website, ServerText.JA)
    }

    @Test
    fun `times in the app's language`() {
        val at = Instant.parse("2026-11-12T15:04:00Z")
        assertEquals("Nov 12, 3:04 PM", Dates.moment(at, Locale.ENGLISH, ZoneOffset.UTC))
        assertEquals("11月12日 15:04", Dates.moment(at, ja, ZoneOffset.UTC))
    }
}
