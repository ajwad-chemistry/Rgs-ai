package ai.nayra.app

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

// Phase 3 Light Red Theme Tokens (No pink anywhere)
object AuraLightRedTokens {
    val Background = Color(0xFFFCEBEC)
    val Card = Color(0xFFF5C8CB)
    val Accent = Color(0xFFEFA0A6)
    val Primary = Color(0xFFC93645)
    val Text = Color(0xFF292929)
    val OnPrimary = Color(0xFFFFFFFF)
    val Success = Color(0xFF166534)
    val Warning = Color(0xFF92400E)
}

private val AuraLightRedColorScheme = lightColorScheme(
    primary = AuraLightRedTokens.Primary,
    onPrimary = AuraLightRedTokens.OnPrimary,
    primaryContainer = AuraLightRedTokens.Card,
    onPrimaryContainer = AuraLightRedTokens.Text,
    secondary = AuraLightRedTokens.Accent,
    onSecondary = AuraLightRedTokens.Text,
    secondaryContainer = AuraLightRedTokens.Card,
    onSecondaryContainer = AuraLightRedTokens.Text,
    background = AuraLightRedTokens.Background,
    onBackground = AuraLightRedTokens.Text,
    surface = AuraLightRedTokens.Background,
    onSurface = AuraLightRedTokens.Text,
    surfaceVariant = AuraLightRedTokens.Card,
    onSurfaceVariant = AuraLightRedTokens.Text,
    outline = AuraLightRedTokens.Accent,
    error = AuraLightRedTokens.Primary,
    onError = AuraLightRedTokens.OnPrimary,
)

@Composable
fun AuraLightRedTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = AuraLightRedColorScheme,
        content = content,
    )
}
