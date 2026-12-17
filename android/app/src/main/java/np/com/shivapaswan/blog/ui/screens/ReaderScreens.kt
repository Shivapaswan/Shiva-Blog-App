package np.com.shivapaswan.blog.ui.screens

import android.content.Intent
import android.net.Uri
import android.text.Html
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.automirrored.filled.TrendingUp
import androidx.compose.material.icons.filled.AccountBalance
import androidx.compose.material.icons.filled.Bookmark
import androidx.compose.material.icons.filled.BookmarkBorder
import androidx.compose.material.icons.filled.Campaign
import androidx.compose.material.icons.filled.Clear
import androidx.compose.material.icons.filled.EditNote
import androidx.compose.material.icons.filled.Gavel
import androidx.compose.material.icons.filled.MenuBook
import androidx.compose.material.icons.filled.Newspaper
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.NotificationsNone
import androidx.compose.material.icons.filled.OpenInNew
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.School
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.Sync
import androidx.compose.material.icons.filled.WorkOutline
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.TabRowDefaults
import androidx.compose.material3.TabRowDefaults.tabIndicatorOffset
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import kotlinx.coroutines.launch
import np.com.shivapaswan.blog.cms.model.CmsUserProfile
import np.com.shivapaswan.blog.data.model.ArticleComment
import np.com.shivapaswan.blog.data.model.BlogArticle
import np.com.shivapaswan.blog.data.model.BlogCategory
import np.com.shivapaswan.blog.data.model.NotificationPreferences
import np.com.shivapaswan.blog.ui.theme.BrandBurntOrange
import np.com.shivapaswan.blog.ui.theme.BrandGold
import np.com.shivapaswan.blog.ui.theme.BrandHeroOrangeEnd
import np.com.shivapaswan.blog.ui.theme.BrandHeroOrangeStart
import np.com.shivapaswan.blog.ui.theme.BrandSlate
import np.com.shivapaswan.blog.ui.viewmodel.MainViewModel

@Composable
fun HomeFeedScreen(
    articles: List<BlogArticle>,
    categories: List<BlogCategory>,
    selectedCategoryId: Int?,
    isLoading: Boolean,
    isOffline: Boolean,
    bookmarks: List<BlogArticle>,
    onSelectCategory: (Int?) -> Unit,
    onRefresh: () -> Unit,
    onToggleBookmark: (BlogArticle) -> Unit,
    onOpenArticle: (BlogArticle) -> Unit,
    onOpenNotifications: () -> Unit,
    onOpenResults: (String) -> Unit,
    onOpenJobs: () -> Unit,
) {
    val featured = remember(articles) { articles.take(5) }
    val popular = remember(articles) {
        if (articles.size > 2) articles.drop(1).take(6) else articles
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background),
    ) {
        // Custom Header matching Screenshot 7
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .size(36.dp)
                    .clip(CircleShape)
                    .background(Color(0xFF1E293B))
                    .border(1.5.dp, BrandGold, CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = "S",
                    color = BrandGold,
                    fontWeight = FontWeight.ExtraBold,
                    fontSize = 18.sp,
                )
            }
            Spacer(modifier = Modifier.width(10.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = "Shiva Blog",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.onBackground,
                )
                Text(
                    text = "shivapaswan.com.np",
                    style = MaterialTheme.typography.labelSmall,
                    color = BrandGold,
                )
            }
            IconButton(onClick = onOpenNotifications) {
                Icon(
                    imageVector = Icons.Default.Notifications,
                    contentDescription = "Notifications & Alerts",
                    tint = MaterialTheme.colorScheme.onBackground,
                )
            }
        }

        if (isOffline) {
            Surface(
                color = BrandBurntOrange.copy(alpha = 0.28f),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 4.dp),
                shape = RoundedCornerShape(10.dp),
            ) {
                Text(
                    text = "Offline mode: reading cached notices & articles.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onBackground,
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                )
            }
        }

        if (isLoading && articles.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = BrandGold)
            }
            return
        }

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            // Quick Portal Access Row
            item {
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 16.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    item {
                        QuickPortalPill(
                            title = "SEE Results",
                            subtitle = "Portal & Guide",
                            icon = Icons.Default.School,
                            iconTint = BrandGold,
                            iconBg = Color(0xFF451A03),
                            onClick = { onOpenResults("SEE") },
                        )
                    }
                    item {
                        QuickPortalPill(
                            title = "NEB Results",
                            subtitle = "Class 11 & 12",
                            icon = Icons.Default.MenuBook,
                            iconTint = BrandGold,
                            iconBg = Color(0xFF422006),
                            onClick = { onOpenResults("NEB") },
                        )
                    }
                    item {
                        QuickPortalPill(
                            title = "Jobs & Vacancies",
                            subtitle = "Lok Sewa & Bank",
                            icon = Icons.Default.WorkOutline,
                            iconTint = Color(0xFF60A5FA),
                            iconBg = Color(0xFF0F2442),
                            onClick = onOpenJobs,
                        )
                    }
                }
            }

            // Featured Articles Carousel
            if (featured.isNotEmpty()) {
                item {
                    SectionHeaderRow(title = "Featured Articles", trailingLabel = "Swipe")
                    Spacer(modifier = Modifier.height(10.dp))
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 16.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        items(featured, key = { "feat_${it.id}" }) { item ->
                            FeaturedCarouselCard(
                                article = item,
                                isSaved = bookmarks.any { it.id == item.id },
                                onToggleBookmark = { onToggleBookmark(item) },
                                onClick = { onOpenArticle(item) },
                            )
                        }
                    }
                }
            }

            // Horizontal Category Filter Pills
            item {
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 16.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    item {
                        CategoryFilterPill(
                            label = "All News",
                            selected = selectedCategoryId == null,
                            onClick = { onSelectCategory(null) },
                        )
                    }
                    items(categories, key = { "home_cat_${it.id}" }) { cat ->
                        CategoryFilterPill(
                            label = cat.name,
                            selected = selectedCategoryId == cat.id,
                            onClick = { onSelectCategory(cat.id) },
                        )
                    }
                }
            }

            // Popular Reads
            if (popular.isNotEmpty()) {
                item {
                    SectionHeaderRow(title = "Popular Reads", trailingLabel = "Trending")
                    Spacer(modifier = Modifier.height(10.dp))
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 16.dp),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        items(popular, key = { "pop_${it.id}" }) { item ->
                            PopularReadCard(
                                article = item,
                                onClick = { onOpenArticle(item) },
                            )
                        }
                    }
                }
            }

            // Latest News & Notices Header
            item {
                SectionHeaderRow(
                    title = "Latest News & Notices",
                    trailingLabel = "${articles.size} posts",
                )
            }

            if (articles.isEmpty()) {
                item {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(32.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Text(
                            "No matching articles found.",
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Spacer(modifier = Modifier.height(10.dp))
                        OutlinedButton(onClick = onRefresh) { Text("Reload Feed") }
                    }
                }
            } else {
                items(articles, key = { "latest_${it.id}" }) { article ->
                    Box(modifier = Modifier.padding(horizontal = 16.dp)) {
                        CompactArticleRowCard(
                            article = article,
                            isSaved = bookmarks.any { it.id == article.id },
                            onToggleBookmark = { onToggleBookmark(article) },
                            onClick = { onOpenArticle(article) },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun QuickPortalPill(
    title: String,
    subtitle: String,
    icon: ImageVector,
    iconTint: Color,
    iconBg: Color,
    onClick: () -> Unit,
) {
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        modifier = Modifier
            .width(172.dp)
            .clickable(onClick = onClick),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .size(34.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .background(iconBg),
                contentAlignment = Alignment.Center,
            ) {
                Icon(icon, contentDescription = null, tint = iconTint, modifier = Modifier.size(18.dp))
            }
            Spacer(modifier = Modifier.width(10.dp))
            Column {
                Text(
                    text = title,
                    style = MaterialTheme.typography.labelLarge,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    text = subtitle,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                )
            }
        }
    }
}

@Composable
private fun SectionHeaderRow(title: String, trailingLabel: String) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = title,
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.Bold,
            color = MaterialTheme.colorScheme.onBackground,
        )
        Text(
            text = trailingLabel,
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.SemiBold,
            color = BrandGold,
        )
    }
}

@Composable
private fun FeaturedCarouselCard(
    article: BlogArticle,
    isSaved: Boolean,
    onToggleBookmark: () -> Unit,
    onClick: () -> Unit,
) {
    Box(
        modifier = Modifier
            .width(276.dp)
            .height(178.dp)
            .clip(RoundedCornerShape(18.dp))
            .background(Color(0xFF1A2230))
            .border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(18.dp))
            .clickable(onClick = onClick),
    ) {
        if (article.featuredImageUrl.startsWith("https://")) {
            AsyncImage(
                model = article.featuredImageUrl,
                contentDescription = article.title,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        }
        // Bottom gradient scrim for crisp text legibility
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(
                    Brush.verticalGradient(
                        colors = listOf(
                            Color.Black.copy(alpha = 0.15f),
                            Color.Black.copy(alpha = 0.55f),
                            Color.Black.copy(alpha = 0.92f),
                        ),
                    ),
                ),
        )
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(12.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Surface(
                color = BrandGold,
                shape = RoundedCornerShape(8.dp),
            ) {
                Text(
                    text = article.categories.firstOrNull()?.name ?: "Notice",
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = FontWeight.Bold,
                    color = BrandSlate,
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                )
            }
            Box(
                modifier = Modifier
                    .size(32.dp)
                    .clip(CircleShape)
                    .background(Color.Black.copy(alpha = 0.55f))
                    .clickable(onClick = onToggleBookmark),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = if (isSaved) Icons.Default.Bookmark else Icons.Default.BookmarkBorder,
                    contentDescription = "Save article",
                    tint = if (isSaved) BrandGold else Color.White,
                    modifier = Modifier.size(18.dp),
                )
            }
        }

        Column(
            modifier = Modifier
                .align(Alignment.BottomStart)
                .padding(12.dp),
        ) {
            Text(
                text = article.title,
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.Bold,
                color = Color.White,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            Spacer(modifier = Modifier.height(4.dp))
            Text(
                text = "${article.formattedDate()} · ${article.readingTimeMinutes} min read",
                style = MaterialTheme.typography.labelSmall,
                color = Color(0xFFCBD5E1),
            )
        }
    }
}

@Composable
private fun CategoryFilterPill(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
) {
    Surface(
        shape = RoundedCornerShape(20.dp),
        color = if (selected) BrandGold else MaterialTheme.colorScheme.surface,
        border = if (selected) null else BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        modifier = Modifier.clickable(onClick = onClick),
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelLarge,
            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
            color = if (selected) BrandSlate else MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
        )
    }
}

@Composable
private fun PopularReadCard(
    article: BlogArticle,
    onClick: () -> Unit,
) {
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        modifier = Modifier
            .width(216.dp)
            .clickable(onClick = onClick),
    ) {
        Column(modifier = Modifier.padding(12.dp)) {
            Text(
                text = article.categories.firstOrNull()?.name ?: "Trending",
                style = MaterialTheme.typography.labelSmall,
                fontWeight = FontWeight.SemiBold,
                color = BrandGold,
                maxLines = 1,
            )
            Spacer(modifier = Modifier.height(6.dp))
            Text(
                text = article.title,
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
fun CompactArticleRowCard(
    article: BlogArticle,
    isSaved: Boolean,
    onToggleBookmark: () -> Unit,
    onClick: () -> Unit,
) {
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick),
    ) {
        Row(
            modifier = Modifier.padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (article.featuredImageUrl.startsWith("https://")) {
                AsyncImage(
                    model = article.featuredImageUrl,
                    contentDescription = article.title,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier
                        .size(86.dp)
                        .clip(RoundedCornerShape(12.dp)),
                )
            } else {
                Box(
                    modifier = Modifier
                        .size(86.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(MaterialTheme.colorScheme.surfaceVariant),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(Icons.Default.Newspaper, contentDescription = null, tint = BrandGold)
                }
            }
            Spacer(modifier = Modifier.width(12.dp))
            Column(modifier = Modifier.weight(1f)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Surface(
                        color = BrandBurntOrange.copy(alpha = 0.72f),
                        shape = RoundedCornerShape(6.dp),
                    ) {
                        Text(
                            text = article.categories.firstOrNull()?.name ?: "News",
                            style = MaterialTheme.typography.labelSmall,
                            fontWeight = FontWeight.SemiBold,
                            color = Color(0xFFFFEDD5),
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                            maxLines = 1,
                        )
                    }
                    Icon(
                        imageVector = if (isSaved) Icons.Default.Bookmark else Icons.Default.BookmarkBorder,
                        contentDescription = "Save article",
                        tint = if (isSaved) BrandGold else MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier
                            .size(20.dp)
                            .clickable(onClick = onToggleBookmark),
                    )
                }
                Spacer(modifier = Modifier.height(6.dp))
                Text(
                    text = article.title,
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(modifier = Modifier.height(6.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        imageVector = Icons.Default.Schedule,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(13.dp),
                    )
                    Spacer(modifier = Modifier.width(4.dp))
                    Text(
                        text = "${article.formattedDate()} · ${article.readingTimeMinutes}m",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
    }
}

private data class FeaturedPortalTile(
    val title: String,
    val subtitle: String,
    val slugHints: List<String>,
    val icon: ImageVector,
    val iconTint: Color,
    val iconBg: Color,
)

@Composable
fun CategoriesPortalsScreen(
    categories: List<BlogCategory>,
    onSelectCategory: (Int) -> Unit,
) {
    val spotlightTiles = remember {
        listOf(
            FeaturedPortalTile(
                title = "Lok Sewa",
                subtitle = "PSC notices & syllabus",
                slugHints = listOf("lok-sewa", "loksewa"),
                icon = Icons.Default.Gavel,
                iconTint = BrandGold,
                iconBg = Color(0xFF3E1C07),
            ),
            FeaturedPortalTile(
                title = "Banking Jobs",
                subtitle = "NRB, RBB, ADBL & private",
                slugHints = listOf("bank", "banking"),
                icon = Icons.Default.AccountBalance,
                iconTint = Color(0xFF2DD4BF),
                iconBg = Color(0xFF0A2A29),
            ),
            FeaturedPortalTile(
                title = "Nepal Government Jobs",
                subtitle = "Federal & provincial posts",
                slugHints = listOf("nepal-govt", "government", "vacancy"),
                icon = Icons.Default.WorkOutline,
                iconTint = Color(0xFF60A5FA),
                iconBg = Color(0xFF0F2442),
            ),
            FeaturedPortalTile(
                title = "NEB",
                subtitle = "Class 11 & 12 exams/results",
                slugHints = listOf("neb"),
                icon = Icons.Default.MenuBook,
                iconTint = Color(0xFFFBBF24),
                iconBg = Color(0xFF3B2607),
            ),
            FeaturedPortalTile(
                title = "SEE",
                subtitle = "Class 10 board & results",
                slugHints = listOf("see"),
                icon = Icons.Default.School,
                iconTint = Color(0xFFF87171),
                iconBg = Color(0xFF3B1219),
            ),
            FeaturedPortalTile(
                title = "Education News",
                subtitle = "Universities & scholarships",
                slugHints = listOf("education"),
                icon = Icons.Default.Newspaper,
                iconTint = Color(0xFF60A5FA),
                iconBg = Color(0xFF102246),
            ),
            FeaturedPortalTile(
                title = "Exam Notices",
                subtitle = "Routines, centers & forms",
                slugHints = listOf("exam"),
                icon = Icons.Default.Campaign,
                iconTint = Color(0xFFA78BFA),
                iconBg = Color(0xFF231645),
            ),
            FeaturedPortalTile(
                title = "Career Guidance",
                subtitle = "Prep tips & study guides",
                slugHints = listOf("career"),
                icon = Icons.AutoMirrored.Filled.TrendingUp,
                iconTint = Color(0xFF34D399),
                iconBg = Color(0xFF0A2B20),
            ),
        )
    }

    val matchedCategories = remember(categories, spotlightTiles) {
        val usedIds = mutableSetOf<Int>()
        val topResolved = spotlightTiles.map { tile ->
            val found = categories.find { cat ->
                val s = cat.slug.lowercase()
                val n = cat.name.lowercase()
                tile.slugHints.any { h -> s.contains(h) || n.contains(h) }
            }
            if (found != null) usedIds.add(found.id)
            tile to found
        }
        val extraCats = categories.filterNot { it.id in usedIds }
        topResolved to extraCats
    }

    val topPairs = remember(matchedCategories) { matchedCategories.first.chunked(2) }
    val extraPairs = remember(matchedCategories) { matchedCategories.second.chunked(2) }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    text = "Categories & Portals",
                    style = MaterialTheme.typography.headlineSmall,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.onBackground,
                )
                Text(
                    text = "Explore Nepalese education news, job alerts, and official sections.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }

        items(topPairs) { rowItems ->
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                rowItems.forEach { (tile, cat) ->
                    Surface(
                        shape = RoundedCornerShape(16.dp),
                        color = MaterialTheme.colorScheme.surface,
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                        modifier = Modifier
                            .weight(1f)
                            .clickable(enabled = cat != null) {
                                cat?.let { onSelectCategory(it.id) }
                            },
                    ) {
                        Column(
                            modifier = Modifier.padding(14.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(38.dp)
                                        .clip(RoundedCornerShape(10.dp))
                                        .background(tile.iconBg),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Icon(
                                        imageVector = tile.icon,
                                        contentDescription = null,
                                        tint = tile.iconTint,
                                        modifier = Modifier.size(20.dp),
                                    )
                                }
                                if (cat != null && cat.count > 0) {
                                    Surface(
                                        color = BrandBurntOrange,
                                        shape = RoundedCornerShape(10.dp),
                                    ) {
                                        Text(
                                            text = "${cat.count}",
                                            style = MaterialTheme.typography.labelSmall,
                                            fontWeight = FontWeight.Bold,
                                            color = Color(0xFFFFEDD5),
                                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                                        )
                                    }
                                }
                            }
                            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(
                                    text = cat?.name ?: tile.title,
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.Bold,
                                    color = MaterialTheme.colorScheme.onSurface,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    text = tile.subtitle,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }
                }
                if (rowItems.size == 1) Spacer(modifier = Modifier.weight(1f))
            }
        }

        if (extraPairs.isNotEmpty()) {
            items(extraPairs) { rowCats ->
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    rowCats.forEach { cat ->
                        Surface(
                            shape = RoundedCornerShape(16.dp),
                            color = MaterialTheme.colorScheme.surface,
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                            modifier = Modifier
                                .weight(1f)
                                .clickable { onSelectCategory(cat.id) },
                        ) {
                            Column(modifier = Modifier.padding(14.dp)) {
                                Text(
                                    text = cat.name,
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.Bold,
                                    color = MaterialTheme.colorScheme.onSurface,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Spacer(modifier = Modifier.height(4.dp))
                                Text(
                                    text = "${cat.count} articles",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = BrandGold,
                                    fontWeight = FontWeight.SemiBold,
                                )
                            }
                        }
                    }
                    if (rowCats.size == 1) Spacer(modifier = Modifier.weight(1f))
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SearchScreen(
    searchQuery: String,
    articles: List<BlogArticle>,
    bookmarks: List<BlogArticle>,
    isLoading: Boolean,
    onSearchChange: (String) -> Unit,
    onToggleBookmark: (BlogArticle) -> Unit,
    onOpenArticle: (BlogArticle) -> Unit,
) {
    var quickScope by remember { mutableStateOf("All") }
    val quickScopes = listOf("All", "Jobs & Lok Sewa", "Exams & Results", "Career")
    val popularTags = listOf(
        "Lok Sewa",
        "SEE Result",
        "NEB Class 12",
        "Banking Vacancy",
        "Exam Routine",
        "Scholarship",
    )

    val displayedArticles = remember(articles, searchQuery, quickScope) {
        articles.filter { art ->
            val catNames = art.categories.joinToString(" ") { it.name.lowercase() }
            when (quickScope) {
                "Jobs & Lok Sewa" -> catNames.contains("lok") || catNames.contains("job") || catNames.contains("bank") || catNames.contains("vacancy")
                "Exams & Results" -> catNames.contains("exam") || catNames.contains("result") || catNames.contains("see") || catNames.contains("neb")
                "Career" -> catNames.contains("career") || catNames.contains("guide") || catNames.contains("article")
                else -> true
            }
        }
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            Text(
                text = "Search Shiva Blog",
                style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onBackground,
            )
        }

        // Rounded Obsidian Search Bar matching Screenshot 4
        item {
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = MaterialTheme.colorScheme.surface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 14.dp, vertical = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(
                        imageVector = Icons.Default.Search,
                        contentDescription = "Search",
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(modifier = Modifier.width(10.dp))
                    Box(modifier = Modifier.weight(1f)) {
                        if (searchQuery.isEmpty()) {
                            Text(
                                text = "Search articles, Lok Sewa, SEE/NEB, jobs...",
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        BasicTextField(
                            value = searchQuery,
                            onValueChange = onSearchChange,
                            singleLine = true,
                            textStyle = TextStyle(
                                color = MaterialTheme.colorScheme.onSurface,
                                fontSize = 15.sp,
                            ),
                            cursorBrush = SolidColor(BrandGold),
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                    if (searchQuery.isNotEmpty()) {
                        Icon(
                            imageVector = Icons.Default.Clear,
                            contentDescription = "Clear search",
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier
                                .size(20.dp)
                                .clickable { onSearchChange("") },
                        )
                    }
                }
            }
        }

        // Scope filter pills
        item {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(quickScopes) { scope ->
                    val selected = quickScope == scope
                    Surface(
                        shape = RoundedCornerShape(20.dp),
                        color = if (selected) BrandBurntOrange else MaterialTheme.colorScheme.surface,
                        border = if (selected) null else BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                        modifier = Modifier.clickable { quickScope = scope },
                    ) {
                        Text(
                            text = scope,
                            style = MaterialTheme.typography.labelLarge,
                            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                            color = if (selected) Color(0xFFFFEDD5) else MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
                        )
                    }
                }
            }
        }

        // Popular Searches
        item {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    text = "Popular Searches",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    fontWeight = FontWeight.SemiBold,
                )
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    popularTags.forEach { tag ->
                        Surface(
                            shape = RoundedCornerShape(20.dp),
                            color = MaterialTheme.colorScheme.surface,
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                            modifier = Modifier.clickable { onSearchChange(tag) },
                        ) {
                            Text(
                                text = tag,
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.onSurface,
                                modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
                            )
                        }
                    }
                }
            }
        }

        if (isLoading && displayedArticles.isEmpty()) {
            item {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(32.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    CircularProgressIndicator(color = BrandGold)
                }
            }
        } else if (displayedArticles.isEmpty()) {
            item {
                Text(
                    text = "No matching notices or articles found.",
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(vertical = 16.dp),
                )
            }
        } else {
            items(displayedArticles, key = { "search_${it.id}" }) { article ->
                CompactArticleRowCard(
                    article = article,
                    isSaved = bookmarks.any { it.id == article.id },
                    onToggleBookmark = { onToggleBookmark(article) },
                    onClick = { onOpenArticle(article) },
                )
            }
        }
    }
}

@Composable
fun SavedOfflineScreen(
    bookmarks: List<BlogArticle>,
    cachedArticles: List<BlogArticle>,
    syncBusy: Boolean,
    onSyncNow: () -> Unit,
    onToggleBookmark: (BlogArticle) -> Unit,
    onOpenArticle: (BlogArticle) -> Unit,
) {
    var selectedTab by remember { mutableIntStateOf(if (bookmarks.isEmpty() && cachedArticles.isNotEmpty()) 1 else 0) }
    val activeList = if (selectedTab == 0) bookmarks else cachedArticles

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background),
    ) {
        // Header + Sync Pill Button matching Screenshot 5
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 14.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column {
                Text(
                    text = "Saved & Offline",
                    style = MaterialTheme.typography.headlineSmall,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.onBackground,
                )
                Text(
                    text = "${bookmarks.size} saved · ${cachedArticles.size} cached",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Button(
                enabled = !syncBusy,
                onClick = onSyncNow,
                shape = RoundedCornerShape(20.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = BrandBurntOrange,
                    contentColor = Color(0xFFFFEDD5),
                ),
                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp),
            ) {
                if (syncBusy) {
                    CircularProgressIndicator(
                        color = Color(0xFFFFEDD5),
                        strokeWidth = 2.dp,
                        modifier = Modifier.size(16.dp),
                    )
                } else {
                    Icon(Icons.Default.Sync, contentDescription = null, modifier = Modifier.size(18.dp))
                }
                Spacer(modifier = Modifier.width(6.dp))
                Text("Sync", fontWeight = FontWeight.Bold)
            }
        }

        // Tabs matching Screenshot 5
        TabRow(
            selectedTabIndex = selectedTab,
            containerColor = MaterialTheme.colorScheme.background,
            contentColor = BrandGold,
            indicator = { tabPositions ->
                TabRowDefaults.SecondaryIndicator(
                    modifier = Modifier.tabIndicatorOffset(tabPositions[selectedTab]),
                    color = BrandGold,
                )
            },
            divider = { HorizontalDivider(color = MaterialTheme.colorScheme.outline) },
        ) {
            Tab(
                selected = selectedTab == 0,
                onClick = { selectedTab = 0 },
                selectedContentColor = BrandGold,
                unselectedContentColor = MaterialTheme.colorScheme.onSurfaceVariant,
                text = { Text("Saved (${bookmarks.size})", fontWeight = FontWeight.SemiBold) },
            )
            Tab(
                selected = selectedTab == 1,
                onClick = { selectedTab = 1 },
                selectedContentColor = BrandGold,
                unselectedContentColor = MaterialTheme.colorScheme.onSurfaceVariant,
                text = { Text("Offline Cache (${cachedArticles.size})", fontWeight = FontWeight.SemiBold) },
            )
        }

        if (activeList.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(24.dp)) {
                    Icon(
                        imageVector = Icons.Default.BookmarkBorder,
                        contentDescription = null,
                        tint = BrandGold,
                        modifier = Modifier.size(40.dp),
                    )
                    Spacer(modifier = Modifier.height(10.dp))
                    Text(
                        text = if (selectedTab == 0) "No saved bookmarks yet." else "Offline cache is empty.",
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.Bold,
                    )
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = "Tap the bookmark icon on any notice to keep it here, or tap Sync to refresh.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        } else {
            LazyColumn(
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                items(activeList, key = { "saved_${selectedTab}_${it.id}" }) { item ->
                    CompactArticleRowCard(
                        article = item,
                        isSaved = bookmarks.any { it.id == item.id },
                        onToggleBookmark = { onToggleBookmark(item) },
                        onClick = { onOpenArticle(item) },
                    )
                }
            }
        }
    }
}

@Composable
fun ProfileTabScreen(
    profile: CmsUserProfile?,
    onOpenAuth: () -> Unit,
    onOpenCmsStudio: () -> Unit,
    onOpenNotifications: () -> Unit,
    onOpenSettings: () -> Unit,
) {
    val activePhoto = profile?.photoUrl?.takeIf { it.startsWith("https://") }
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Text(
            text = "Profile & Account",
            style = MaterialTheme.typography.headlineSmall,
            fontWeight = FontWeight.Bold,
            color = MaterialTheme.colorScheme.onBackground,
        )

        // Hero Gradient Card matching Screenshot 2
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(20.dp))
                .background(
                    Brush.linearGradient(
                        colors = listOf(BrandHeroOrangeStart, BrandHeroOrangeEnd),
                    ),
                )
                .padding(18.dp),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        modifier = Modifier
                            .size(56.dp)
                            .clip(CircleShape)
                            .background(BrandGold),
                        contentAlignment = Alignment.Center,
                    ) {
                        if (activePhoto != null) {
                            AsyncImage(
                                model = activePhoto,
                                contentDescription = "Profile photo",
                                contentScale = ContentScale.Crop,
                                modifier = Modifier.fillMaxSize(),
                            )
                        } else {
                            Icon(
                                imageVector = Icons.Default.Person,
                                contentDescription = null,
                                tint = BrandSlate,
                                modifier = Modifier.size(30.dp),
                            )
                        }
                    }
                    Spacer(modifier = Modifier.width(14.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = profile?.displayName?.ifBlank { null } ?: "Guest Reader",
                            style = MaterialTheme.typography.titleLarge,
                            fontWeight = FontWeight.Bold,
                            color = Color.White,
                        )
                        Spacer(modifier = Modifier.height(2.dp))
                        Text(
                            text = if (profile != null) {
                                "${profile.email} · ${profile.wpRoleLabel}"
                            } else {
                                "Sign in to comment, apply as a writer, or publish via Shiva Blog CMS."
                            },
                            style = MaterialTheme.typography.bodySmall,
                            color = Color(0xFFFFEDD5),
                        )
                    }
                }

                Button(
                    onClick = onOpenAuth,
                    shape = RoundedCornerShape(24.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = BrandGold,
                        contentColor = BrandSlate,
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp),
                ) {
                    Text(
                        text = if (profile != null) "Manage Account & Security" else "Sign In or Create Account",
                        fontWeight = FontWeight.Bold,
                    )
                }
            }
        }

        // Action List Cards matching Screenshot 2
        ProfileActionCard(
            title = if (profile != null && !profile.isApprovedForCms) {
                "Apply to Become a Content Writer"
            } else {
                "Shiva Blog CMS Studio"
            },
            subtitle = if (profile != null && !profile.isApprovedForCms) {
                "Submit writer onboarding details and track approval status"
            } else {
                "Compose Nepali & English posts, upload media, SEO & review"
            },
            icon = Icons.Default.EditNote,
            onClick = onOpenCmsStudio,
        )

        ProfileActionCard(
            title = "Notifications & Topic Alerts",
            subtitle = "Manage Lok Sewa, Banking, SEE/NEB & Editorial notifications",
            icon = Icons.Default.Notifications,
            onClick = onOpenNotifications,
        )

        ProfileActionCard(
            title = "App Settings & Dark Mode",
            subtitle = "Theme preference, reader font size, offline storage & privacy",
            icon = Icons.Default.Settings,
            onClick = onOpenSettings,
        )
    }
}

@Composable
private fun ProfileActionCard(
    title: String,
    subtitle: String,
    icon: ImageVector,
    onClick: () -> Unit,
) {
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick),
    ) {
        Row(
            modifier = Modifier.padding(16.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .size(44.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(Color(0xFF2B1C08)),
                contentAlignment = Alignment.Center,
            ) {
                Icon(icon, contentDescription = null, tint = BrandGold, modifier = Modifier.size(22.dp))
            }
            Spacer(modifier = Modifier.width(14.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = title,
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.onSurface,
                )
                Spacer(modifier = Modifier.height(2.dp))
                Text(
                    text = subtitle,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NotificationsAlertsScreen(
    prefs: NotificationPreferences,
    recentArticles: List<BlogArticle>,
    onUpdatePrefs: (NotificationPreferences) -> Unit,
    onOpenArticle: (BlogArticle) -> Unit,
    onBack: () -> Unit,
) {
    var selectedTab by remember { mutableIntStateOf(1) } // Preferences tab selected by default as in Screenshot 6

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            TopAppBar(
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = MaterialTheme.colorScheme.background,
                    titleContentColor = MaterialTheme.colorScheme.onBackground,
                ),
                title = { Text("Notifications & Alerts", fontWeight = FontWeight.SemiBold) },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
            )
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
        ) {
            TabRow(
                selectedTabIndex = selectedTab,
                containerColor = MaterialTheme.colorScheme.background,
                contentColor = BrandGold,
                indicator = { tabPositions ->
                    TabRowDefaults.SecondaryIndicator(
                        modifier = Modifier.tabIndicatorOffset(tabPositions[selectedTab]),
                        color = BrandGold,
                    )
                },
                divider = { HorizontalDivider(color = MaterialTheme.colorScheme.outline) },
            ) {
                Tab(
                    selected = selectedTab == 0,
                    onClick = { selectedTab = 0 },
                    selectedContentColor = BrandGold,
                    unselectedContentColor = MaterialTheme.colorScheme.onSurfaceVariant,
                    text = { Text("History (${recentArticles.take(5).size})", fontWeight = FontWeight.SemiBold) },
                )
                Tab(
                    selected = selectedTab == 1,
                    onClick = { selectedTab = 1 },
                    selectedContentColor = BrandGold,
                    unselectedContentColor = MaterialTheme.colorScheme.onSurfaceVariant,
                    text = { Text("Preferences", fontWeight = FontWeight.SemiBold) },
                )
            }

            if (selectedTab == 0) {
                val alerts = recentArticles.take(5)
                if (alerts.isEmpty()) {
                    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Icon(
                                Icons.Default.NotificationsNone,
                                contentDescription = null,
                                tint = BrandGold,
                                modifier = Modifier.size(38.dp),
                            )
                            Spacer(modifier = Modifier.height(8.dp))
                            Text("No recent alerts yet.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                } else {
                    LazyColumn(
                        contentPadding = PaddingValues(16.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        items(alerts, key = { "notif_${it.id}" }) { art ->
                            Surface(
                                shape = RoundedCornerShape(16.dp),
                                color = MaterialTheme.colorScheme.surface,
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable { onOpenArticle(art) },
                            ) {
                                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Text(
                                        text = art.categories.firstOrNull()?.name ?: "Notice",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = BrandGold,
                                        fontWeight = FontWeight.Bold,
                                    )
                                    Text(
                                        text = art.title,
                                        style = MaterialTheme.typography.bodyMedium,
                                        fontWeight = FontWeight.SemiBold,
                                    )
                                    Text(
                                        text = art.formattedDate(),
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                            }
                        }
                    }
                }
            } else {
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .verticalScroll(rememberScrollState())
                        .padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    NotificationToggleRow(
                        title = "All Push Notifications",
                        subtitle = "Master toggle for alert delivery",
                        checked = prefs.allPushEnabled,
                        onCheckedChange = { onUpdatePrefs(prefs.copy(allPushEnabled = it)) },
                    )
                    NotificationToggleRow(
                        title = "New Articles",
                        subtitle = "Latest news & study posts from Shiva Blog",
                        checked = prefs.newArticles,
                        enabled = prefs.allPushEnabled,
                        onCheckedChange = { onUpdatePrefs(prefs.copy(newArticles = it)) },
                    )
                    NotificationToggleRow(
                        title = "Lok Sewa Vacancy Alerts",
                        subtitle = "PSC notices, syllabus & government openings",
                        checked = prefs.lokSewaAlerts,
                        enabled = prefs.allPushEnabled,
                        onCheckedChange = { onUpdatePrefs(prefs.copy(lokSewaAlerts = it)) },
                    )
                    NotificationToggleRow(
                        title = "Banking Job Alerts",
                        subtitle = "NRB, RBB, ADBL & private bank recruitment",
                        checked = prefs.bankingAlerts,
                        enabled = prefs.allPushEnabled,
                        onCheckedChange = { onUpdatePrefs(prefs.copy(bankingAlerts = it)) },
                    )
                    NotificationToggleRow(
                        title = "SEE & NEB Results",
                        subtitle = "Class 10, 11 & 12 result publication alerts",
                        checked = prefs.seeNebResults,
                        enabled = prefs.allPushEnabled,
                        onCheckedChange = { onUpdatePrefs(prefs.copy(seeNebResults = it)) },
                    )
                    NotificationToggleRow(
                        title = "Exam Routine Notices",
                        subtitle = "Board & university exam schedules",
                        checked = prefs.examRoutineNotices,
                        enabled = prefs.allPushEnabled,
                        onCheckedChange = { onUpdatePrefs(prefs.copy(examRoutineNotices = it)) },
                    )
                    NotificationToggleRow(
                        title = "Editorial & CMS Updates",
                        subtitle = "Submission approvals, revisions & comments",
                        checked = prefs.editorialUpdates,
                        enabled = prefs.allPushEnabled,
                        onCheckedChange = { onUpdatePrefs(prefs.copy(editorialUpdates = it)) },
                    )
                }
            }
        }
    }
}

@Composable
private fun NotificationToggleRow(
    title: String,
    subtitle: String,
    checked: Boolean,
    enabled: Boolean = true,
    onCheckedChange: (Boolean) -> Unit,
) {
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = title,
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.onSurface,
                )
                Text(
                    text = subtitle,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Spacer(modifier = Modifier.width(12.dp))
            Switch(
                checked = checked,
                enabled = enabled,
                onCheckedChange = onCheckedChange,
                colors = SwitchDefaults.colors(
                    checkedThumbColor = BrandSlate,
                    checkedTrackColor = BrandGold,
                    uncheckedThumbColor = MaterialTheme.colorScheme.onSurfaceVariant,
                    uncheckedTrackColor = MaterialTheme.colorScheme.surfaceVariant,
                ),
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AppSettingsScreen(
    themeMode: String,
    readerFontScale: Float,
    autoRefreshEnabled: Boolean,
    cachedCount: Int,
    onThemeChange: (String) -> Unit,
    onFontScaleChange: (Float) -> Unit,
    onAutoRefreshChange: (Boolean) -> Unit,
    onClearCache: () -> Unit,
    onBack: () -> Unit,
) {
    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            TopAppBar(
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = MaterialTheme.colorScheme.background,
                    titleContentColor = MaterialTheme.colorScheme.onBackground,
                ),
                title = { Text("App Settings & Dark Mode", fontWeight = FontWeight.SemiBold) },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
            )
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = MaterialTheme.colorScheme.surface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Theme Preference", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                    SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
                        listOf("light" to "Light", "dark" to "Dark", "system" to "System").forEachIndexed { i, (key, label) ->
                            SegmentedButton(
                                selected = themeMode == key,
                                onClick = { onThemeChange(key) },
                                shape = SegmentedButtonDefaults.itemShape(i, 3),
                                label = { Text(label) },
                            )
                        }
                    }
                }
            }

            Surface(
                shape = RoundedCornerShape(16.dp),
                color = MaterialTheme.colorScheme.surface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Reader Font Size", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                    SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
                        listOf(0.9f to "Small", 1.0f to "Normal", 1.15f to "Large").forEachIndexed { i, (scale, label) ->
                            SegmentedButton(
                                selected = kotlin.math.abs(readerFontScale - scale) < 0.05f,
                                onClick = { onFontScaleChange(scale) },
                                shape = SegmentedButtonDefaults.itemShape(i, 3),
                                label = { Text(label) },
                            )
                        }
                    }
                }
            }

            NotificationToggleRow(
                title = "Auto-Refresh Feed",
                subtitle = "Keep notices and offline reading cache updated automatically",
                checked = autoRefreshEnabled,
                onCheckedChange = onAutoRefreshChange,
            )

            Surface(
                shape = RoundedCornerShape(16.dp),
                color = MaterialTheme.colorScheme.surface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Row(
                    modifier = Modifier.padding(14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Offline Article Cache", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                        Text(
                            "$cachedCount cached notices stored locally",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    OutlinedButton(
                        enabled = cachedCount > 0,
                        onClick = onClearCache,
                    ) {
                        Text("Clear Cache")
                    }
                }
            }

            Surface(
                shape = RoundedCornerShape(16.dp),
                color = MaterialTheme.colorScheme.surface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("Security & Privacy", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                    Text(
                        "All connections use strict HTTPS and session credentials stay encrypted inside Android Keystore.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun JobsVacanciesScreen(
    articles: List<BlogArticle>,
    bookmarks: List<BlogArticle>,
    onToggleBookmark: (BlogArticle) -> Unit,
    onOpenArticle: (BlogArticle) -> Unit,
    onBack: (() -> Unit)? = null,
) {
    val jobArticles = remember(articles) {
        articles.filter { art -> art.categories.any { it.id in setOf(8, 4, 12, 9, 3) } }
    }
    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            if (onBack != null) {
                TopAppBar(
                    colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background),
                    title = { Text("Jobs & Vacancies", fontWeight = FontWeight.Bold) },
                    navigationIcon = {
                        IconButton(onClick = onBack) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                        }
                    },
                )
            }
        },
    ) { padding ->
        if (jobArticles.isEmpty()) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(padding),
                contentAlignment = Alignment.Center,
            ) {
                Text("No job vacancies loaded yet.")
            }
        } else {
            LazyColumn(
                modifier = Modifier.padding(padding),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                items(jobArticles, key = { "job_${it.id}" }) { job ->
                    CompactArticleRowCard(
                        article = job,
                        isSaved = bookmarks.any { it.id == job.id },
                        onToggleBookmark = { onToggleBookmark(job) },
                        onClick = { onOpenArticle(job) },
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ResultsLookupScreen(
    initialBoard: String = "SEE",
    onBack: (() -> Unit)? = null,
) {
    val context = LocalContext.current
    var board by remember(initialBoard) { mutableStateOf(initialBoard) }
    var symbolNumber by remember { mutableStateOf("") }
    val portalUrl = if (board == "SEE") "https://see.ntc.net.np" else "https://neb.ntc.net.np"

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            if (onBack != null) {
                TopAppBar(
                    colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background),
                    title = { Text("SEE & NEB Results", fontWeight = FontWeight.Bold) },
                    navigationIcon = {
                        IconButton(onClick = onBack) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                        }
                    },
                )
            }
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(16.dp),
        ) {
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = MaterialTheme.colorScheme.surface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Text(
                        text = "SEE & NEB Official Result Lookup",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                    )
                    Spacer(modifier = Modifier.height(12.dp))
                    SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
                        SegmentedButton(
                            selected = board == "SEE",
                            onClick = { board = "SEE" },
                            shape = SegmentedButtonDefaults.itemShape(0, 2),
                            label = { Text("SEE (Class 10)") },
                        )
                        SegmentedButton(
                            selected = board == "NEB",
                            onClick = { board = "NEB" },
                            shape = SegmentedButtonDefaults.itemShape(1, 2),
                            label = { Text("NEB (Class 11/12)") },
                        )
                    }
                    Spacer(modifier = Modifier.height(12.dp))
                    OutlinedTextField(
                        value = symbolNumber,
                        onValueChange = { symbolNumber = it },
                        label = { Text("Symbol Number") },
                        placeholder = { Text("e.g. 02104512A") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Spacer(modifier = Modifier.height(14.dp))
                    Button(
                        onClick = {
                            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(portalUrl)))
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = BrandGold, contentColor = BrandSlate),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Icon(Icons.Default.OpenInNew, contentDescription = null)
                        Spacer(modifier = Modifier.width(8.dp))
                        Text("Open Official $board Portal", fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ArticleDetailScreen(
    article: BlogArticle,
    isBookmarked: Boolean,
    profile: CmsUserProfile?,
    readerFontScale: Float,
    viewModel: MainViewModel,
    onToggleBookmark: () -> Unit,
    onOpenAuthToComment: () -> Unit,
    onOpenRelatedArticle: (BlogArticle) -> Unit,
    onBack: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val vacancySpecs = remember(article.id) { article.extractVacancySpecs() }

    var comments by remember(article.id) { mutableStateOf<List<ArticleComment>>(emptyList()) }
    var commentText by remember { mutableStateOf("") }
    var commentBusy by remember { mutableStateOf(false) }
    var commentMsg by remember { mutableStateOf<String?>(null) }

    var relatedPool by remember(article.id) { mutableStateOf<List<BlogArticle>>(emptyList()) }
    var relatedVisibleCount by remember(article.id) { mutableIntStateOf(4) }
    var relatedPage by remember(article.id) { mutableIntStateOf(1) }
    var loadingRelated by remember(article.id) { mutableStateOf(true) }

    LaunchedEffect(article.id) {
        viewModel.recordArticleView(article)
        comments = viewModel.loadComments(article.id)
        loadingRelated = true
        relatedPool = viewModel.loadRelatedArticles(article, page = 1)
        loadingRelated = false
    }

    val bodyText = remember(article.contentHtml) {
        Html.fromHtml(article.contentHtml, Html.FROM_HTML_MODE_COMPACT).toString().trim()
    }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            TopAppBar(
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background),
                title = { Text(article.categories.firstOrNull()?.name ?: "Article", maxLines = 1) },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
                actions = {
                    IconButton(onClick = onToggleBookmark) {
                        Icon(
                            if (isBookmarked) Icons.Default.Bookmark else Icons.Default.BookmarkBorder,
                            contentDescription = "Bookmark",
                            tint = if (isBookmarked) BrandGold else MaterialTheme.colorScheme.onSurface,
                        )
                    }
                    IconButton(onClick = {
                        val shareIntent = Intent(Intent.ACTION_SEND).apply {
                            type = "text/plain"
                            putExtra(Intent.EXTRA_SUBJECT, article.title)
                            putExtra(Intent.EXTRA_TEXT, "${article.title}\n${article.link}")
                        }
                        context.startActivity(Intent.createChooser(shareIntent, "Share article"))
                    }) {
                        Icon(Icons.Default.Share, contentDescription = "Share")
                    }
                },
            )
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            if (article.featuredImageUrl.startsWith("https://")) {
                AsyncImage(
                    model = article.featuredImageUrl,
                    contentDescription = article.title,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(210.dp)
                        .clip(RoundedCornerShape(14.dp)),
                )
            }

            Text(
                text = article.title,
                style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.ExtraBold,
            )

            Text(
                text = "By ${article.authorName} · ${article.formattedDate()} · ${article.readingTimeMinutes} min read",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )

            // Vacancy Specifications shown ONLY when genuine vacancy specifications exist
            if (vacancySpecs != null) {
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = BrandBurntOrange.copy(alpha = 0.2f),
                    border = BorderStroke(1.dp, BrandGold.copy(alpha = 0.5f)),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Default.WorkOutline, contentDescription = null, tint = BrandGold)
                            Spacer(modifier = Modifier.width(6.dp))
                            Text("Vacancy Specifications", fontWeight = FontWeight.Bold, color = BrandGold)
                        }
                        vacancySpecs.organization?.let { Text("Organization: $it") }
                        vacancySpecs.positions?.let { Text("Positions: $it") }
                        vacancySpecs.deadline?.let { Text("Deadline: $it") }
                        vacancySpecs.qualification?.let { Text("Qualification: $it") }
                    }
                }
            }

            Text(
                text = bodyText,
                fontSize = (16f * readerFontScale).sp,
                lineHeight = (24f * readerFontScale).sp,
                color = MaterialTheme.colorScheme.onBackground,
            )

            HorizontalDivider(color = MaterialTheme.colorScheme.outline)

            Text("Comments (${comments.size})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            if (profile == null) {
                OutlinedButton(onClick = onOpenAuthToComment, modifier = Modifier.fillMaxWidth()) {
                    Text("Sign in or Register to Comment")
                }
            } else {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(
                        value = commentText,
                        onValueChange = { commentText = it },
                        placeholder = { Text("Write a comment...") },
                        modifier = Modifier.weight(1f),
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    IconButton(
                        enabled = !commentBusy && commentText.trim().length >= 2,
                        onClick = {
                            scope.launch {
                                commentBusy = true
                                commentMsg = null
                                viewModel.submitComment(article.id, commentText)
                                    .onSuccess {
                                        comments = listOf(it) + comments
                                        commentText = ""
                                        commentMsg = "Comment submitted."
                                    }
                                    .onFailure { commentMsg = it.message }
                                commentBusy = false
                            }
                        },
                    ) {
                        Icon(Icons.AutoMirrored.Filled.Send, contentDescription = "Submit Comment", tint = BrandGold)
                    }
                }
                commentMsg?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = BrandGold) }
            }

            comments.forEach { c ->
                Card(
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(modifier = Modifier.padding(12.dp)) {
                        Text(
                            text = "${c.authorName}${c.authorRoleLabel?.let { " · $it" } ?: ""}",
                            fontWeight = FontWeight.Bold,
                            style = MaterialTheme.typography.labelLarge,
                        )
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(c.content, style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }

            HorizontalDivider(color = MaterialTheme.colorScheme.outline)

            Text("Related Content", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            if (loadingRelated) {
                CircularProgressIndicator(color = BrandGold, modifier = Modifier.align(Alignment.CenterHorizontally))
            } else if (relatedPool.isEmpty()) {
                Text("No related content available right now.", style = MaterialTheme.typography.bodySmall)
            } else {
                relatedPool.take(relatedVisibleCount).forEach { rel ->
                    CompactArticleRowCard(
                        article = rel,
                        isSaved = false,
                        onToggleBookmark = { viewModel.toggleBookmark(rel) },
                        onClick = { onOpenRelatedArticle(rel) },
                    )
                }
                if (relatedVisibleCount < relatedPool.size || relatedPool.size >= 8) {
                    TextButton(
                        onClick = {
                            if (relatedVisibleCount < relatedPool.size) {
                                relatedVisibleCount += 4
                            } else {
                                scope.launch {
                                    val next = relatedPage + 1
                                    val more = viewModel.loadRelatedArticles(article, page = next)
                                    val existingIds = relatedPool.map { it.id }.toSet()
                                    relatedPool = relatedPool + more.filterNot { it.id in existingIds }
                                    relatedPage = next
                                    relatedVisibleCount += 4
                                }
                            }
                        },
                        modifier = Modifier.align(Alignment.CenterHorizontally),
                    ) {
                        Text("Load More Related Content", color = BrandGold)
                    }
                }
            }
        }
    }
}
