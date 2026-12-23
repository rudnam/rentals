package com.rudnam.rentals.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.captureRoboImage
import com.rudnam.rentals.core.designsystem.theme.RentalsTheme
import com.rudnam.rentals.core.model.AppUpdate
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The update notice, into build/outputs/roborazzi. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w411dp-h891dp-xxhdpi")
class UpdateNoticeScreenshotTest {
    @get:Rule
    val compose = createComposeRule()

    private val update = AppUpdate(42, "1.0.42", "https://rentals.example/download/rentals.apk")

    private fun shot(name: String, dark: Boolean = false) {
        compose.setContent {
            RentalsTheme(darkTheme = dark) {
                Box(Modifier.padding(16.dp)) { UpdateNotice(update, onLater = {}, onUpdate = {}) }
            }
        }
        compose.onRoot().captureRoboImage("build/outputs/roborazzi/update-notice-$name.png")
    }

    @Test
    fun light() = shot("light")

    @Test
    fun dark() = shot("dark", dark = true)

    @Test
    @Config(qualifiers = "ja-w411dp-h891dp-xxhdpi")
    fun japanese() = shot("ja")
}
