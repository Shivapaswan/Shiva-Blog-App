package np.com.shivapaswan.blog.ui.screens

import android.content.Intent
import android.net.Uri
import android.text.Html
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Bookmark
import androidx.compose.material.icons.filled.BookmarkBorder
import androidx.compose.material.icons.filled.Clear
import androidx.compose.material.icons.filled.EditNote
import androidx.compose.material.icons.filled.OpenInNew
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.WorkOutline
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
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
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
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
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import kotlinx.coroutines.launch
import np.com.shivapaswan.blog.cms.model.CmsUserProfile
import np.com.shivapaswan.blog.data.model.ArticleComment
import np.com.shivapaswan.blog.data.model.BlogArticle
import np.com.shivapaswan.blog.data.model.BlogCategory
import np.com.shivapaswan.blog.ui.theme.BrandGold
import np.com.shivapaswan.blog.ui.theme.BrandSlate
import np.com.shivapaswan.blog.ui.viewmodel.MainViewModel

@Composable
fun HomeFeedScreen(
    articles: List<BlogArticle>,
    categories: List<BlogCategory>,
    selectedCategoryId: Int?,
    searchQuery: String,
    isLoading: Boolean,
    isOffline: Boolean,
    bookmarks: List<BlogArticle>,
    onSelectCategory: (Int?) -> Unit,
    onSearchChange: (String) -> Unit,
    onRefresh: () -> Unit,
    onToggleBookmark: (BlogArticle) -> Unit,
    onOpenArticle: (BlogArticle) -> Unit,
) {
    Column(modifier = Modifier.fillMaxSize()) {
        if (isOffline) {
            Surface(
                color = MaterialTheme.colorScheme.primaryContainer,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text(
                    text = "Offline mode: showing cached articles.",
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
                )
            }
        }

        OutlinedTextField(
            value = searchQuery,
            onValueChange = onSearchChange,
            placeholder = { Text("Search SEE, NEB, Lok Sewa, Banking...") },
            leadingIcon = { Icon(Icons.Default.Search, contentDescription = "Search") },
            trailingIcon = {
                if (searchQuery.isNotEmpty()) {
                    IconButton(onClick = { onSearchChange("") }) {
                        Icon(Icons.Default.Clear, contentDescription = "Clear")
                    }
                } else {
                    IconButton(onClick = onRefresh) {
                        Icon(Icons.Default.Refresh, contentDescription = "Refresh")
                    }
                }
            },
            singleLine = true,
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 10.dp),
        )

        LazyRow(
            contentPadding = PaddingValues(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            item {
                FilterChip(
                    selected = selectedCategoryId == null,
                    onClick = { onSelectCategory(null) },
                    label = { Text("All News") },
                )
            }
            items(categories, key = { it.id }) { cat ->
                FilterChip(
                    selected = selectedCategoryId == cat.id,
                    onClick = { onSelectCategory(cat.id) },
                    label = { Text(cat.name) },
                )
            }
        }

        Spacer(modifier = Modifier.height(6.dp))

        if (isLoading && articles.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = BrandGold)
            }
        } else if (articles.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("No matching articles found.")
                    Spacer(modifier = Modifier.height(8.dp))
                    OutlinedButton(onClick = onRefresh) { Text("Reload") }
                }
            }
        } else {
            LazyColumn(
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                items(articles, key = { it.id }) { article ->
                    val saved = bookmarks.any { it.id == article.id }
                    ArticleCard(
                        article = article,
                        isSaved = saved,
                        onToggleBookmark = { onToggleBookmark(article) },
                        onClick = { onOpenArticle(article) },
                    )
                }
            }
        }
    }
}

@Composable
private fun ArticleCard(
    article: BlogArticle,
    isSaved: Boolean,
    onToggleBookmark: () -> Unit,
    onClick: () -> Unit,
) {
    Card(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick),
        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
    ) {
        Column {
            if (article.featuredImageUrl.startsWith("https://")) {
                AsyncImage(
                    model = article.featuredImageUrl,
                    contentDescription = article.title,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(175.dp),
                )
            }
            Column(modifier = Modifier.padding(14.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        text = "${article.categories.firstOrNull()?.name ?: "News"} · ${article.publishedDate.substringBefore("T")}",
                        style = MaterialTheme.typography.labelMedium,
                        color = BrandGold,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.weight(1f),
                    )
                    IconButton(onClick = onToggleBookmark, modifier = Modifier.size(32.dp)) {
                        Icon(
                            imageVector = if (isSaved) Icons.Default.Bookmark else Icons.Default.BookmarkBorder,
                            contentDescription = "Save article",
                            tint = if (isSaved) BrandGold else MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = article.title,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                if (article.excerpt.isNotBlank()) {
                    Spacer(modifier = Modifier.height(6.dp))
                    Text(
                        text = article.excerpt,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 3,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
}

@Composable
fun JobsVacanciesScreen(
    articles: List<BlogArticle>,
    bookmarks: List<BlogArticle>,
    onToggleBookmark: (BlogArticle) -> Unit,
    onOpenArticle: (BlogArticle) -> Unit,
) {
    val jobArticles = remember(articles) {
        articles.filter { art -> art.categories.any { it.id in setOf(8, 4, 12, 9, 3) } }
    }
    if (jobArticles.isEmpty()) {
        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Text("No job vacancies loaded yet.")
        }
        return
    }
    LazyColumn(
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        items(jobArticles, key = { it.id }) { job ->
            ArticleCard(
                article = job,
                isSaved = bookmarks.any { it.id == job.id },
                onToggleBookmark = { onToggleBookmark(job) },
                onClick = { onOpenArticle(job) },
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ResultsLookupScreen() {
    val context = LocalContext.current
    var board by remember { mutableStateOf("SEE") }
    var symbolNumber by remember { mutableStateOf("") }
    val portalUrl = if (board == "SEE") "https://see.ntc.net.np" else "https://neb.ntc.net.np"

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
    ) {
        Card(modifier = Modifier.fillMaxWidth()) {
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

@Composable
fun SavedBookmarksScreen(
    bookmarks: List<BlogArticle>,
    onRemoveBookmark: (BlogArticle) -> Unit,
    onOpenArticle: (BlogArticle) -> Unit,
) {
    if (bookmarks.isEmpty()) {
        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Text("No saved offline articles yet.")
        }
        return
    }
    LazyColumn(
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        items(bookmarks, key = { it.id }) { item ->
            ArticleCard(
                article = item,
                isSaved = true,
                onToggleBookmark = { onRemoveBookmark(item) },
                onClick = { onOpenArticle(item) },
            )
        }
    }
}

@Composable
fun ProfileTabScreen(
    profile: CmsUserProfile?,
    themeMode: String,
    onThemeChange: (String) -> Unit,
    onOpenAuth: () -> Unit,
    onOpenCmsStudio: () -> Unit,
) {
    val activePhoto = profile?.photoUrl?.takeIf { it.startsWith("https://") }
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Card(modifier = Modifier.fillMaxWidth()) {
            Row(
                modifier = Modifier.padding(14.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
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
                        Icon(Icons.Default.Person, contentDescription = null, tint = BrandSlate)
                    }
                }
                Spacer(modifier = Modifier.width(12.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = profile?.displayName?.ifBlank { null } ?: "Guest Reader Mode",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                    )
                    Text(
                        text = if (profile != null) {
                            "${profile.email} · ${profile.wpRoleLabel}"
                        } else {
                            "Sign in to sync account, security & bookmarks"
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Button(
                    onClick = onOpenAuth,
                    colors = ButtonDefaults.buttonColors(containerColor = BrandGold, contentColor = BrandSlate),
                ) {
                    Text(if (profile != null) "Manage" else "Login", fontWeight = FontWeight.Bold)
                }
            }
        }

        Card(
            modifier = Modifier
                .fillMaxWidth()
                .clickable(onClick = onOpenCmsStudio),
        ) {
            Row(
                modifier = Modifier.padding(16.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    modifier = Modifier
                        .size(44.dp)
                        .clip(CircleShape)
                        .background(BrandGold),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(Icons.Default.EditNote, contentDescription = null, tint = BrandSlate)
                }
                Spacer(modifier = Modifier.width(12.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = if (profile != null && !profile.isApprovedForCms) {
                            "Apply to Become a Content Writer"
                        } else {
                            "Shiva Blog CMS Studio"
                        },
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.Bold,
                    )
                    Text(
                        text = if (profile != null && !profile.isApprovedForCms) {
                            "CMS Studio opens once your writer application is approved"
                        } else {
                            "Write Nepali & English articles, upload media, SEO & review"
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }

        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(14.dp)) {
                Text("Theme Preference", fontWeight = FontWeight.Bold)
                Spacer(modifier = Modifier.height(10.dp))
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
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ArticleDetailScreen(
    article: BlogArticle,
    isBookmarked: Boolean,
    profile: CmsUserProfile?,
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
        topBar = {
            TopAppBar(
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
                text = "By ${article.authorName} · ${article.publishedDate.substringBefore("T")}",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )

            // Vacancy Specifications shown ONLY when genuine vacancy specifications exist
            if (vacancySpecs != null) {
                Card(
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer),
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Default.WorkOutline, contentDescription = null, tint = BrandSlate)
                            Spacer(modifier = Modifier.width(6.dp))
                            Text("Vacancy Specifications", fontWeight = FontWeight.Bold, color = BrandSlate)
                        }
                        vacancySpecs.organization?.let { Text("Organization: $it", color = BrandSlate) }
                        vacancySpecs.positions?.let { Text("Positions: $it", color = BrandSlate) }
                        vacancySpecs.deadline?.let { Text("Deadline: $it", color = BrandSlate) }
                        vacancySpecs.qualification?.let { Text("Qualification: $it", color = BrandSlate) }
                    }
                }
            }

            Text(
                text = bodyText,
                style = MaterialTheme.typography.bodyLarge,
            )

            HorizontalDivider()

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
                Card(modifier = Modifier.fillMaxWidth()) {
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

            HorizontalDivider()

            Text("Related Content", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            if (loadingRelated) {
                CircularProgressIndicator(modifier = Modifier.align(Alignment.CenterHorizontally))
            } else if (relatedPool.isEmpty()) {
                Text("No related content available right now.", style = MaterialTheme.typography.bodySmall)
            } else {
                relatedPool.take(relatedVisibleCount).forEach { rel ->
                    Card(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { onOpenRelatedArticle(rel) },
                    ) {
                        Column(modifier = Modifier.padding(12.dp)) {
                            Text(rel.title, fontWeight = FontWeight.SemiBold, maxLines = 2)
                            Text(
                                "${rel.categories.firstOrNull()?.name ?: "News"} · ${rel.publishedDate.substringBefore("T")}",
                                style = MaterialTheme.typography.labelSmall,
                                color = BrandGold,
                            )
                        }
                    }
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
                        Text("Load More Related Content")
                    }
                }
            }
        }
    }
}
