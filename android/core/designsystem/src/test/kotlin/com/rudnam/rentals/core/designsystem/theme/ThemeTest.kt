package com.rudnam.rentals.core.designsystem.theme

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File

/**
 * The colours are the website's (the tokens at the top of web/src/styles.css),
 * copied by hand: a colour changed there is changed here, or the app and the
 * website drift apart.
 */
class ThemeTest {
    private val css = File("../../../web/src/styles.css").readText()

    /** The `--name: #rrggbb` tokens in the first block that starts at [start]. */
    private fun tokens(start: String): Map<String, String> {
        val at = css.indexOf(start)
        check(at >= 0) { "no $start in styles.css" }
        val block = css.substring(at).substringBefore("}")
        return Regex("""--([a-z-]+):\s*(#[0-9a-fA-F]{6})\b""").findAll(block)
            .associate { it.groupValues[1] to it.groupValues[2].lowercase() }
    }

    private fun hex(c: Color) = "#%06x".format(c.toArgb() and 0xFFFFFF)

    private fun RentalsColors.asTokens() = mapOf(
        "bg" to bg, "surface" to surface, "text" to text, "muted" to muted, "border" to border,
        "accent" to accent, "accent-text" to accentText, "danger" to danger,
    ).mapValues { hex(it.value) }

    @Test
    fun `light colours are the website's`() {
        assertEquals(tokens(":root {"), LightRentalsColors.asTokens())
    }

    @Test
    fun `dark colours are the website's`() {
        assertEquals(tokens("@media (prefers-color-scheme: dark)"), DarkRentalsColors.asTokens())
    }
}
