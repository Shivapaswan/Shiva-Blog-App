package np.com.shivapaswan.blog.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

val BrandGold = Color(0xFFD1881F)
val BrandSlate = Color(0xFF0F172A)
val BrandGoldContainer = Color(0xFFFEF3C7)
val BrandDarkSurface = Color(0xFF0B1120)
val BrandDarkCard = Color(0xFF162033)

private val LightColors = lightColorScheme(
    primary = BrandGold,
    onPrimary = BrandSlate,
    primaryContainer = BrandGoldContainer,
    onPrimaryContainer = BrandSlate,
    secondary = BrandSlate,
    onSecondary = Color.White,
    background = Color(0xFFF8FAFC),
    onBackground = BrandSlate,
    surface = Color.White,
    onSurface = BrandSlate,
)

private val DarkColors = darkColorScheme(
    primary = BrandGold,
    onPrimary = BrandSlate,
    primaryContainer = Color(0xFF452A06),
    onPrimaryContainer = BrandGoldContainer,
    secondary = Color(0xFF94A3B8),
    onSecondary = BrandSlate,
    background = BrandDarkSurface,
    onBackground = Color(0xFFF1F5F9),
    surface = BrandDarkCard,
    onSurface = Color(0xFFF1F5F9),
)

@Composable
fun ShivaBlogTheme(
    themeMode: String = "system",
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
