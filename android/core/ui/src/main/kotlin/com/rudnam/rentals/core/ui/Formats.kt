package com.rudnam.rentals.core.ui

import android.content.ActivityNotFoundException
import android.content.Context
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.ui.platform.LocalConfiguration
import androidx.core.net.toUri
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** The app's language now: the phone's, or the one picked for the app in Android's settings. */
val currentLocale: Locale
    @Composable @ReadOnlyComposable
    get() = LocalConfiguration.current.locales[0]

/** Times as the app writes them, in its language. */
object Dates {
    /** "Nov 12, 3:04 PM" (11月12日 15:04): when something happened. */
    fun moment(at: Instant, locale: Locale, zone: ZoneId = ZoneId.systemDefault()): String {
        val pattern = if (locale.language == "ja") "M月d日 H:mm" else "MMM d, h:mm a"
        return at.atZone(zone).format(DateTimeFormatter.ofPattern(pattern, locale))
    }
}

/** Opens a web page in a Custom Tab: the phone's browser, over the app. */
fun Context.openWeb(url: String) {
    try {
        CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(this, url.toUri())
    } catch (_: ActivityNotFoundException) {
        // No browser at all: nothing to open it with.
    }
}
