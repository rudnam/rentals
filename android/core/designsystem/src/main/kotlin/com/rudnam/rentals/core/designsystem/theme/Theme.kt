package com.rudnam.rentals.core.designsystem.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import com.rudnam.rentals.core.designsystem.R

/**
 * The website's design tokens (the top of web/src/styles.css), light and
 * dark, so the app and the website look the same; ThemeTest keeps them so.
 * Material 3's roles are filled from these, so its components match.
 * Restyle the app by changing them in both places.
 */
@Immutable
data class RentalsColors(
    val isDark: Boolean,
    val bg: Color,
    val surface: Color,
    val text: Color,
    val muted: Color,
    val border: Color,
    /** The main action and links. */
    val accent: Color,
    val accentText: Color,
    val danger: Color,
) {
    /** A soft wash of the accent: what's picked, a notice. */
    val highlight: Color get() = accent.copy(alpha = if (isDark) 0.18f else 0.10f)

    /** A step below the surface: fields, quiet buttons. */
    val sunken: Color get() = text.copy(alpha = 0.06f)
}

val LightRentalsColors = RentalsColors(
    isDark = false,
    bg = Color(0xFFF7F6F2),
    surface = Color(0xFFFFFFFF),
    text = Color(0xFF1D1F1E),
    muted = Color(0xFF66706B),
    border = Color(0xFFDEDCD4),
    accent = Color(0xFF2F5D50),
    accentText = Color(0xFFFFFFFF),
    danger = Color(0xFFB3261E),
)

val DarkRentalsColors = RentalsColors(
    isDark = true,
    bg = Color(0xFF141716),
    surface = Color(0xFF1D2120),
    text = Color(0xFFE8EBE9),
    muted = Color(0xFF9AA5A0),
    border = Color(0xFF2F3533),
    accent = Color(0xFF7CC0A8),
    accentText = Color(0xFF0D1A15),
    danger = Color(0xFFF2B8B5),
)

private val LocalRentalsColors = staticCompositionLocalOf { LightRentalsColors }

private fun RentalsColors.asColorScheme(): ColorScheme {
    val base = if (isDark) darkColorScheme() else lightColorScheme()
    return base.copy(
        primary = accent,
        onPrimary = accentText,
        primaryContainer = highlight,
        onPrimaryContainer = text,
        secondary = muted,
        onSecondary = surface,
        background = bg,
        onBackground = text,
        surface = bg,
        onSurface = text,
        surfaceVariant = surface,
        onSurfaceVariant = muted,
        surfaceTint = Color.Transparent,
        surfaceBright = surface,
        surfaceDim = bg,
        surfaceContainerLowest = surface,
        surfaceContainerLow = surface,
        surfaceContainer = surface,
        surfaceContainerHigh = surface,
        surfaceContainerHighest = surface,
        inverseSurface = text,
        inverseOnSurface = bg,
        outline = border,
        outlineVariant = border,
        error = danger,
        onError = surface,
    )
}

/** Inter (converted by android/fonts.py). It has Latin only: Japanese falls back to the phone's own font. */
val Inter = FontFamily(
    Font(R.font.inter_regular, FontWeight.Normal),
    Font(R.font.inter_medium, FontWeight.Medium),
    Font(R.font.inter_semibold, FontWeight.SemiBold),
)

private val base = TextStyle(fontFamily = Inter, letterSpacing = (-0.005).em)

/** Material 3's type scale in Inter: semibold headings with tight tracking, 15sp text. */
val RentalsTypography = Typography(
    displaySmall = base.copy(fontSize = 32.sp, lineHeight = 38.sp, fontWeight = FontWeight.SemiBold, letterSpacing = (-0.03).em),
    headlineMedium = base.copy(fontSize = 26.sp, lineHeight = 32.sp, fontWeight = FontWeight.SemiBold, letterSpacing = (-0.025).em),
    headlineSmall = base.copy(fontSize = 22.sp, lineHeight = 28.sp, fontWeight = FontWeight.SemiBold, letterSpacing = (-0.02).em),
    titleLarge = base.copy(fontSize = 20.sp, lineHeight = 26.sp, fontWeight = FontWeight.SemiBold, letterSpacing = (-0.02).em),
    titleMedium = base.copy(fontSize = 16.sp, lineHeight = 22.sp, fontWeight = FontWeight.SemiBold),
    titleSmall = base.copy(fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold),
    bodyLarge = base.copy(fontSize = 16.sp, lineHeight = 23.sp),
    bodyMedium = base.copy(fontSize = 15.sp, lineHeight = 21.sp),
    bodySmall = base.copy(fontSize = 13.sp, lineHeight = 18.sp),
    labelLarge = base.copy(fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium),
    labelMedium = base.copy(fontSize = 13.sp, lineHeight = 18.sp, fontWeight = FontWeight.Medium),
    labelSmall = base.copy(fontSize = 11.sp, lineHeight = 16.sp, fontWeight = FontWeight.Medium),
)

/** The website's radius (--radius: 10px) for fields, buttons and cards. */
private val RentalsShapes = Shapes(
    extraSmall = RoundedCornerShape(6.dp),
    small = RoundedCornerShape(10.dp),
    medium = RoundedCornerShape(10.dp),
    large = RoundedCornerShape(14.dp),
    extraLarge = RoundedCornerShape(24.dp),
)

/** The app's theme. [darkTheme] follows Settings › Appearance; by default, the phone. No dynamic colour: the app has its own. */
@Composable
fun RentalsTheme(darkTheme: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
    val colors = if (darkTheme) DarkRentalsColors else LightRentalsColors
    CompositionLocalProvider(LocalRentalsColors provides colors) {
        MaterialTheme(colorScheme = colors.asColorScheme(), typography = RentalsTypography, shapes = RentalsShapes, content = content)
    }
}

/** The app's own colours, for what Material's roles don't name. */
object RentalsTheme {
    val colors: RentalsColors
        @Composable @ReadOnlyComposable
        get() = LocalRentalsColors.current
}
