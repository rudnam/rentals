package com.rudnam.rentals.core.designsystem.component

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.rudnam.rentals.core.designsystem.theme.RentalsTheme

/** The website's .card: the surface colour, rounded, with a hairline border. */
@Composable
fun RentalsCard(
    modifier: Modifier = Modifier,
    padding: PaddingValues = PaddingValues(16.dp),
    spacing: Int = 12,
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = RentalsTheme.colors
    Surface(modifier = modifier, shape = MaterialTheme.shapes.large, color = colors.surface, border = BorderStroke(1.dp, colors.border)) {
        Column(Modifier.padding(padding), verticalArrangement = Arrangement.spacedBy(spacing.dp), content = content)
    }
}

/** A card's heading. */
@Composable
fun CardTitle(text: String, modifier: Modifier = Modifier) {
    Text(text, modifier, style = MaterialTheme.typography.titleMedium)
}

/** Small grey help under a field or control (.muted). */
@Composable
fun Hint(text: String, modifier: Modifier = Modifier, color: Color = RentalsTheme.colors.muted) {
    Text(text, modifier, style = MaterialTheme.typography.bodySmall, color = color)
}

/** Something that went wrong, said where it happened; read out when it appears. */
@Composable
fun ErrorText(text: String, modifier: Modifier = Modifier) {
    Text(
        text,
        modifier.semantics { liveRegion = LiveRegionMode.Polite },
        style = MaterialTheme.typography.bodyMedium,
        color = RentalsTheme.colors.danger,
    )
}

/** A notice across the page: a message, and buttons under it (Update / Later). */
@Composable
fun Notice(
    modifier: Modifier = Modifier,
    actions: @Composable RowScope.() -> Unit = {},
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = RentalsTheme.colors
    Surface(
        modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite },
        shape = MaterialTheme.shapes.medium,
        color = colors.highlight,
        contentColor = colors.text,
    ) {
        Column(Modifier.padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            content()
            Row(Modifier.align(Alignment.End), horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically, content = actions)
        }
    }
}

/** The main action, in the accent colour. */
@Composable
fun PrimaryButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, danger: Boolean = false) {
    val colors = RentalsTheme.colors
    val fill = if (danger) colors.danger else colors.accent
    val ink = if (danger) colors.surface else colors.accentText
    Button(
        onClick = onClick,
        modifier = modifier.height(48.dp),
        enabled = enabled,
        shape = MaterialTheme.shapes.small,
        // Not ready yet (nothing typed): faded, as the website fades a button, not Material's grey.
        colors = ButtonDefaults.buttonColors(
            containerColor = fill,
            contentColor = ink,
            disabledContainerColor = fill.copy(alpha = 0.4f),
            disabledContentColor = ink.copy(alpha = 0.8f),
        ),
        contentPadding = PaddingValues(horizontal = 20.dp),
    ) {
        Text(text, style = MaterialTheme.typography.labelLarge, textAlign = TextAlign.Center)
    }
}

/** A quieter action (.secondary): bordered, on the surface colour. */
@Composable
fun SecondaryButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true) {
    val colors = RentalsTheme.colors
    Button(
        onClick = onClick,
        modifier = modifier.height(44.dp),
        enabled = enabled,
        shape = MaterialTheme.shapes.small,
        border = BorderStroke(1.dp, colors.border),
        colors = ButtonDefaults.buttonColors(
            containerColor = colors.surface,
            contentColor = colors.text,
            disabledContainerColor = colors.surface,
            disabledContentColor = colors.text.copy(alpha = 0.4f),
        ),
        contentPadding = PaddingValues(horizontal = 16.dp),
    ) {
        Text(text, style = MaterialTheme.typography.labelLarge)
    }
}

/** A text button (.link); [danger] for deleting, [quiet] in grey. */
@Composable
fun LinkButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    danger: Boolean = false,
    quiet: Boolean = false,
) {
    val colors = RentalsTheme.colors
    TextButton(onClick = onClick, modifier = modifier, enabled = enabled, contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp)) {
        Text(
            text,
            style = MaterialTheme.typography.labelLarge,
            color = when {
                danger -> colors.danger
                quiet -> colors.muted
                else -> colors.accent
            },
        )
    }
}

/** Two or three choices side by side, one picked (Auto / Light / Dark). */
@Composable
fun Segmented(options: List<String>, selected: Int, onSelect: (Int) -> Unit, modifier: Modifier = Modifier) {
    val colors = RentalsTheme.colors
    Row(
        modifier
            .clip(RoundedCornerShape(12.dp))
            .background(colors.sunken)
            .padding(3.dp)
            .selectableGroup(),
        horizontalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        options.forEachIndexed { i, label ->
            val on = i == selected
            // The picked one fades in rather than jumping.
            val fill by animateColorAsState(if (on) colors.surface else colors.surface.copy(alpha = 0f), label = "segment")
            val ink by animateColorAsState(if (on) colors.text else colors.muted, label = "segment-text")
            Box(
                Modifier
                    .clip(RoundedCornerShape(9.dp))
                    .background(fill)
                    .selectable(selected = on, role = Role.RadioButton, onClick = { onSelect(i) })
                    .padding(horizontal = 14.dp, vertical = 8.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(label, style = MaterialTheme.typography.labelLarge, color = ink)
            }
        }
    }
}

/** Grey bars in the shape of what's coming, while a list loads for the first time. */
@Composable
fun Skeleton(modifier: Modifier = Modifier, rows: Int = 3) {
    val pulse by rememberInfiniteTransition(label = "skeleton").animateFloat(
        initialValue = 0.55f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(900), RepeatMode.Reverse),
        label = "pulse",
    )
    Column(modifier.fillMaxWidth().alpha(pulse), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        repeat(rows) {
            Box(Modifier.fillMaxWidth().height(64.dp).clip(MaterialTheme.shapes.large).background(RentalsTheme.colors.sunken))
        }
    }
}

/** A list that's empty, with what to do about it. */
@Composable
fun EmptyState(title: String, body: String?, modifier: Modifier = Modifier) {
    Column(
        modifier.fillMaxWidth().padding(vertical = 32.dp, horizontal = 16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(title, style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
        if (body != null) Text(body, style = MaterialTheme.typography.bodyMedium, color = RentalsTheme.colors.muted, textAlign = TextAlign.Center)
    }
}

/** A row in a card: a label, an optional detail under it, and what's at its end; tappable with [onClick]. */
@Composable
fun SettingRow(
    title: String,
    modifier: Modifier = Modifier,
    detail: String? = null,
    onClick: (() -> Unit)? = null,
    trailing: @Composable () -> Unit = {},
) {
    Row(
        modifier
            .fillMaxWidth()
            .then(if (onClick != null) Modifier.clip(MaterialTheme.shapes.small).clickable(onClick = onClick) else Modifier)
            .padding(vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title, style = MaterialTheme.typography.bodyLarge)
            if (detail != null) Hint(detail)
        }
        trailing()
    }
}

/**
 * A page of the app, on the app's background: opaque, so that while the back
 * gesture slides it away the page under it doesn't show through.
 */
@Composable
fun Page(content: @Composable () -> Unit) {
    Box(Modifier.fillMaxSize().background(RentalsTheme.colors.bg)) { content() }
}
