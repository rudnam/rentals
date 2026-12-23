package com.rudnam.rentals.feature.notes

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import com.github.takahirom.roborazzi.captureRoboImage
import com.rudnam.rentals.core.data.Outcome
import com.rudnam.rentals.core.designsystem.component.Page
import com.rudnam.rentals.core.designsystem.theme.RentalsTheme
import com.rudnam.rentals.core.model.Pending
import com.rudnam.rentals.core.testing.Samples
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.util.TimeZone

/** The notes page at phone size, into build/outputs/roborazzi. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w411dp-h891dp-xxhdpi")
class NotesScreenshotTest {
    @get:Rule
    val compose = createComposeRule()

    private val actions = object : NotesActions {
        override fun setDraft(draft: String) {}
        override fun add() {}
        override fun delete(id: Long) {}
        override fun refresh() {}
    }

    private fun shot(name: String, state: NotesUiState, dark: Boolean = false) {
        // The same times on every machine.
        TimeZone.setDefault(TimeZone.getTimeZone("UTC"))
        compose.setContent { RentalsTheme(darkTheme = dark) { Page { NotesScreen(state, actions, onOpenSettings = {}) } } }
        compose.onRoot().captureRoboImage("build/outputs/roborazzi/notes-$name.png")
    }

    private val refused = Samples.notes.mapIndexed { i, n -> if (i == 0) n.copy(pending = Pending.Refused("a note must be 1 to 10000 characters")) else n }

    @Test
    fun light() = shot("light", NotesUiState(Samples.notes, loading = false, draft = "Pick up the parcel"))

    @Test
    fun dark() = shot("dark", NotesUiState(refused, loading = false), dark = true)

    @Test
    @Config(qualifiers = "ja-w411dp-h891dp-xxhdpi")
    fun japanese() = shot("ja", NotesUiState(Samples.notesJa, loading = false, problem = Outcome.Offline))

    @Test
    fun empty() = shot("empty", NotesUiState(emptyList(), loading = false))
}
