package np.com.shivapaswan.blog.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

// Screenshot-matched obsidian & warm amber-orange design tokens
val BrandGold = Color(0xFFF59E0B)
val BrandAmberDeep = Color(0xFFD97706)
val BrandBurntOrange = Color(0xFF9A3412)
val BrandHeroOrangeStart = Color(0xFFB84B07)
val BrandHeroOrangeEnd = Color(0xFF8C3006)
val BrandSlate = Color(0xFF0B0F17)
val BrandGoldContainer = Color(0xFFFEF3C7)
val BrandDarkSurface = Color(0xFF080B10)
val BrandDarkCard = Color(0xFF11161F)
val BrandDarkBorder = Color(0xFF1E2633)
val BrandDarkNavBar = Color(0xFF0B0F17)
val BrandMutedText = Color(0xFF94A3B8)

private val LightColors = lightColorScheme(
    primary = BrandAmberDeep,
    onPrimary = Color.White,
    primaryContainer = BrandGoldContainer,
    onPrimaryContainer = Color(0xFF451A03),
    secondary = Color(0xFF1E293B),
    onSecondary = Color.White,
    background = Color(0xFFF8FAFC),
    onBackground = Color(0xFF0F172A),
    surface = Color.White,
    onSurface = Color(0xFF0F172A),
    surfaceVariant = Color(0xFFF1F5F9),
    onSurfaceVariant = Color(0xFF475569),
    outline = Color(0xFFE2E8F0),
)

private val DarkColors = darkColorScheme(
    primary = BrandGold,
    onPrimary = Color(0xFF080B10),
    primaryContainer = BrandBurntOrange,
    onPrimaryContainer = Color(0xFFFFEDD5),
    secondary = BrandMutedText,
    onSecondary = Color(0xFF080B10),
    background = BrandDarkSurface,
    onBackground = Color(0xFFF8FAFC),
    surface = BrandDarkCard,
    onSurface = Color(0xFFF8FAFC),
    surfaceVariant = Color(0xFF171E29),
    onSurfaceVariant = BrandMutedText,
    outline = BrandDarkBorder,
)

@Composable
fun ShivaBlogTheme(
    themeMode: String = "dark",
    content: @Composable () -> Unit,
) {
    val darkTheme = when (themeMode) {
        "dark" -> true
        "light" -> false
        else -> isSystemInDarkTheme()
    }
    MaterialTheme(
        colorScheme = if (darkTheme) DarkColors else LightColors,
        content = content,
    )
}
