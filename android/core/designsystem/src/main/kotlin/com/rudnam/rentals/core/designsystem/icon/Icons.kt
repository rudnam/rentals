package com.rudnam.rentals.core.designsystem.icon

import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/** The app's line icons: SVG paths on a 24-unit grid, drawn with one round 2-unit stroke. */
object RentalsIcons {
    const val add = "M12 5v14M5 12h14"
    const val back = "M15 5l-7 7 7 7"
    const val trash = "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"
    const val settings = "M4 7h10M18 7h2M4 17h4M12 17h8M16 7a2 2 0 1 1-4 0a2 2 0 1 1 4 0zM10 17a2 2 0 1 1-4 0a2 2 0 1 1 4 0z"
    const val clock = "M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0zM12 7v5l3 2"

    private val cache = HashMap<String, ImageVector>()

    fun line(d: String): ImageVector = cache.getOrPut(d) {
        ImageVector.Builder(defaultWidth = 24.dp, defaultHeight = 24.dp, viewportWidth = 24f, viewportHeight = 24f)
            .addPath(
                pathData = PathParser().parsePathString(d).toNodes(),
                fill = null,
                stroke = SolidColor(Color.Black),
                strokeLineWidth = 2f,
                strokeLineCap = StrokeCap.Round,
                strokeLineJoin = StrokeJoin.Round,
            )
            .build()
    }
}

/** One of [RentalsIcons]' line icons, in the content colour unless given another. */
@Composable
fun LineIcon(
    path: String,
    contentDescription: String?,
    modifier: Modifier = Modifier,
    tint: Color = LocalContentColor.current,
    size: Dp = 24.dp,
) {
    Icon(RentalsIcons.line(path), contentDescription, modifier.size(size), tint)
}
