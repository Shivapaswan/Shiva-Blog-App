package np.com.shivapaswan.blog.cms.ui

import android.net.Uri
import android.text.Html
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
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
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Clear
import androidx.compose.material.icons.filled.CloudDone
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Group
import androidx.compose.material.icons.filled.Image
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.PhotoLibrary
import androidx.compose.material.icons.filled.Preview
import androidx.compose.material.icons.filled.RateReview
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import np.com.shivapaswan.blog.ShivaBlogApplication
import np.com.shivapaswan.blog.cms.model.CmsArticle
import np.com.shivapaswan.blog.cms.model.CmsArticleStatus
import np.com.shivapaswan.blog.cms.model.CmsConflictException
import np.com.shivapaswan.blog.cms.model.CmsMediaItem
import np.com.shivapaswan.blog.cms.model.CmsNotificationItem
import np.com.shivapaswan.blog.cms.model.PopularTag
import np.com.shivapaswan.blog.data.model.BlogCategory
import np.com.shivapaswan.blog.ui.theme.BrandBurntOrange
import np.com.shivapaswan.blog.ui.theme.BrandGold
import np.com.shivapaswan.blog.ui.theme.BrandSlate
import np.com.shivapaswan.blog.ui.viewmodel.MainViewModel
import np.com.shivapaswan.blog.ui.viewmodel.ReaderUiState
import np.com.shivapaswan.blog.worker.DraftSyncWorker
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private enum class CmsView(val title: String) {
    HOME("Shiva Blog CMS"),
    EDITOR("Article Editor"),
    MEDIA("Media Library"),
    ALERTS("Editorial Alerts"),
    REVIEW("Review Queue"),
    USERS("Manage Writers & Users"),
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun CmsStudioScreen(
    uiState: ReaderUiState,
    viewModel: MainViewModel,
    onOpenAuth: () -> Unit,
    onBack: () -> Unit,
) {
    val context = LocalContext.current
    val app = context.applicationContext as ShivaBlogApplication
    val dao = app.database.dao()
    val cmsRepo = viewModel.cmsRepo
    val scope = rememberCoroutineScope()
    val profile = uiState.profile

    if (profile == null) {
        Scaffold(
            containerColor = MaterialTheme.colorScheme.background,
            topBar = {
                TopAppBar(
                    colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background),
                    title = { Text("Shiva Blog CMS Studio") },
                    navigationIcon = {
                        IconButton(onClick = onBack) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                        }
                    },
                )
            },
        ) { padding ->
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(padding)
                    .padding(24.dp),
                contentAlignment = Alignment.Center,
            ) {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Text(
                        "Sign in to access Shiva Blog CMS Studio",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                    )
                    Text(
                        "Writers and editors can draft Nepali & English articles, upload images, and manage editorial submissions.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Button(
                        onClick = onOpenAuth,
                        colors = ButtonDefaults.buttonColors(containerColor = BrandGold, contentColor = BrandSlate),
                    ) { Text("Login / Register", fontWeight = FontWeight.Bold) }
                }
            }
        }
        return
    }

    if (!profile.isApprovedForCms) {
        Scaffold(
            containerColor = MaterialTheme.colorScheme.background,
            topBar = {
                TopAppBar(
                    colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background),
                    title = { Text("Writer Onboarding") },
                    navigationIcon = {
                        IconButton(onClick = onBack) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                        }
                    },
                )
            },
        ) { padding ->
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(padding),
            ) {
                WriterApplyView(
                    profile = profile,
                    cmsRepo = cmsRepo,
                    onApprovedRefresh = { viewModel.refreshSecurityPanels() },
                )
            }
        }
        return
    }

    var currentView by remember { mutableStateOf(CmsView.HOME) }
    var articles by remember { mutableStateOf<List<CmsArticle>>(emptyList()) }
    var totalCountServer by remember { mutableIntStateOf(0) }
    var pendingQueue by remember { mutableStateOf<List<CmsArticle>>(emptyList()) }
    var localDrafts by remember { mutableStateOf<List<CmsArticle>>(emptyList()) }
    var mediaItems by remember { mutableStateOf<List<CmsMediaItem>>(emptyList()) }
    var popularTags by remember { mutableStateOf<List<PopularTag>>(emptyList()) }
    var notifications by remember { mutableStateOf<List<CmsNotificationItem>>(emptyList()) }
    var loadingCms by remember { mutableStateOf(true) }
    var bannerMsg by remember { mutableStateOf<String?>(null) }
    var bannerErr by remember { mutableStateOf<String?>(null) }

    // Submissions filter, sort & preview state
    var artSearch by remember { mutableStateOf("") }
    var artStatusFilter by remember { mutableStateOf("all") }
    var artSortBy by remember { mutableStateOf("modified") }
    var artSortOrder by remember { mutableStateOf("DESC") }
    var artPage by remember { mutableIntStateOf(1) }
    var artTotalPages by remember { mutableIntStateOf(1) }
    var previewArticle by remember { mutableStateOf<CmsArticle?>(null) }
    var editorialCommentText by remember { mutableStateOf("") }

    fun emptyDraft(): CmsArticle = CmsArticle(
        localId = "draft_${System.currentTimeMillis()}",
        title = "",
        contentHtml = "",
        status = CmsArticleStatus.DRAFT,
    )

    var editingArticle by remember { mutableStateOf(emptyDraft()) }
    var customTagInput by remember { mutableStateOf("") }
    var showSeoSection by remember { mutableStateOf(false) }
    var lastSavedLabel by remember { mutableStateOf<String?>(null) }
    var savingEditor by remember { mutableStateOf(false) }
    var uploadingMedia by remember { mutableStateOf(false) }
    var insertIntoBodyNext by remember { mutableStateOf(false) }
    var conflictState by remember { mutableStateOf<CmsConflictException?>(null) }

    // Review reject dialog
    var reviewRejectTarget by remember { mutableStateOf<CmsArticle?>(null) }
    var reviewRejectReason by remember { mutableStateOf("") }

    BackHandler(enabled = currentView != CmsView.HOME) {
        currentView = CmsView.HOME
    }

    fun refreshLocalDrafts() {
        scope.launch {
            localDrafts = dao.getAllDrafts().map(CmsArticle::fromEntity)
        }
    }

    fun refreshArticlesPage(targetPage: Int = artPage) {
        scope.launch {
            loadingCms = true
            runCatching {
                cmsRepo.fetchManagedArticles(
                    page = targetPage,
                    perPage = 20,
                    status = artStatusFilter.takeIf { it != "all" },
                    categoryId = null,
                    search = artSearch.takeIf { it.isNotBlank() },
                    orderBy = artSortBy,
                    order = artSortOrder,
                )
            }.onSuccess { (list, total, totalPages) ->
                articles = list
                totalCountServer = total
                artTotalPages = totalPages.coerceAtLeast(1)
            }.onFailure {
                bannerErr = it.message
            }
            loadingCms = false
        }
    }

    fun refreshAllCmsData() {
        scope.launch {
            loadingCms = true
            bannerErr = null
            refreshLocalDrafts()
            runCatching {
                cmsRepo.fetchManagedArticles(
                    page = artPage,
                    perPage = 20,
                    status = artStatusFilter.takeIf { it != "all" },
                    categoryId = null,
                    search = artSearch.takeIf { it.isNotBlank() },
                    orderBy = artSortBy,
                    order = artSortOrder,
                )
            }.onSuccess { (list, total, totalPages) ->
                articles = list
                totalCountServer = total
                artTotalPages = totalPages.coerceAtLeast(1)
            }
            if (profile.role.isReviewer) {
                runCatching { cmsRepo.fetchManagedArticles(page = 1, perPage = 40, status = "pending") }
                    .onSuccess { (queue, _, _) -> pendingQueue = queue }
            }
            runCatching { cmsRepo.fetchManagedMedia() }.onSuccess { mediaItems = it }
            runCatching { cmsRepo.fetchPopularTags() }.onSuccess { popularTags = it }
            runCatching { cmsRepo.fetchNotifications() }.onSuccess { notifications = it }
            loadingCms = false
        }
    }

    LaunchedEffect(profile.id) { refreshAllCmsData() }

    // Debounced auto-save to Room offline queue
    LaunchedEffect(
        editingArticle.localId,
        editingArticle.title,
        editingArticle.contentHtml,
        editingArticle.excerpt,
        editingArticle.categoryIds,
        editingArticle.tagNames,
        editingArticle.featuredMediaId,
        editingArticle.seoTitle,
        editingArticle.seoDescription,
    ) {
        if (editingArticle.title.isBlank() && editingArticle.contentHtml.isBlank()) return@LaunchedEffect
        delay(2500)
        val nowIso = SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date())
        val queued = editingArticle.copy(pendingSync = true, updatedAt = nowIso)
        dao.upsertDraft(queued.toEntity())
        refreshLocalDrafts()
        DraftSyncWorker.enqueue(context)
        lastSavedLabel = "Auto-saved offline at $nowIso"
    }

    val mediaUploadLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.GetContent(),
    ) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            uploadingMedia = true
            bannerErr = null
            bannerMsg = null
            runCatching {
                val bytes = viewModel.compressUriToJpeg(context, uri, maxDim = 1600, quality = 85)
                cmsRepo.uploadImageBytes(
                    bytes = bytes,
                    title = editingArticle.title.ifBlank { "Shiva Blog Image" },
                    altText = editingArticle.title.ifBlank { "Shiva Blog Media" },
                )
            }.onSuccess { item ->
                mediaItems = listOf(item) + mediaItems
                if (insertIntoBodyNext) {
                    val imgTag = "\n<figure><img src=\"${item.url}\" alt=\"${item.altText}\" /></figure>\n"
                    editingArticle = editingArticle.copy(
                        contentHtml = editingArticle.contentHtml + imgTag,
                    )
                    bannerMsg = "Uploaded and inserted image into article body."
                } else {
                    editingArticle = editingArticle.copy(
                        featuredMediaId = item.id,
                        featuredImageUrl = item.url,
                    )
                    bannerMsg = "Uploaded and set as featured image."
                }
            }.onFailure {
                bannerErr = it.message ?: "Image upload failed."
            }
            uploadingMedia = false
            insertIntoBodyNext = false
        }
    }

    fun submitEditorArticle(targetStatus: CmsArticleStatus, forceOverwrite: Boolean = false) {
        if (editingArticle.title.trim().length < 3) {
            bannerErr = "Please enter an article title before saving."
            return
        }
        scope.launch {
            savingEditor = true
            bannerErr = null
            bannerMsg = null
            val payload = editingArticle.copy(status = targetStatus)
            try {
                val saved = cmsRepo.saveOrSubmitArticle(payload, forceOverwrite = forceOverwrite)
                dao.deleteDraft(editingArticle.localId)
                editingArticle = saved
                lastSavedLabel = "Synced at ${SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date())}"
                bannerMsg = when (targetStatus) {
                    CmsArticleStatus.PUBLISHED -> "Article published."
                    CmsArticleStatus.PENDING -> "Submitted for editorial review."
                    else -> "Draft saved to server."
                }
                currentView = CmsView.HOME
                refreshAllCmsData()
            } catch (conflict: CmsConflictException) {
                conflictState = conflict
            } catch (e: Exception) {
                val nowIso = SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date())
                dao.upsertDraft(payload.copy(pendingSync = true, updatedAt = nowIso).toEntity())
                DraftSyncWorker.enqueue(context)
                lastSavedLabel = "Saved offline (queued for sync)"
                bannerErr = e.message ?: "Saved locally; will sync when connection resumes."
                refreshLocalDrafts()
            }
            savingEditor = false
        }
    }

    val unreadAlerts = notifications.count { !it.read }
    val totalStat = maxOf(totalCountServer, articles.size) + localDrafts.size
    val publishedCount = articles.count { it.status == CmsArticleStatus.PUBLISHED }
    val pendingCount = articles.count { it.status == CmsArticleStatus.PENDING }
    val draftCount = articles.count { it.status == CmsArticleStatus.DRAFT } + localDrafts.size

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            TopAppBar(
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = MaterialTheme.colorScheme.background,
                    titleContentColor = MaterialTheme.colorScheme.onBackground,
                ),
                title = {
                    Column {
                        Text(
                            text = currentView.title,
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                        )
                        Text(
                            text = profile.wpRoleLabel,
                            style = MaterialTheme.typography.labelSmall,
                            color = BrandGold,
                        )
                    }
                },
                navigationIcon = {
                    IconButton(onClick = {
                        if (currentView == CmsView.HOME) onBack() else currentView = CmsView.HOME
                    }) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
                actions = {
                    IconButton(onClick = {
                        currentView = if (currentView == CmsView.MEDIA) CmsView.HOME else CmsView.MEDIA
                    }) {
                        Icon(
                            Icons.Default.PhotoLibrary,
                            contentDescription = "Media Library",
                            tint = if (currentView == CmsView.MEDIA) BrandGold else MaterialTheme.colorScheme.onBackground,
                        )
                    }
                    IconButton(onClick = {
                        currentView = if (currentView == CmsView.ALERTS) CmsView.HOME else CmsView.ALERTS
                    }) {
                        if (unreadAlerts > 0) {
                            BadgedBox(badge = { Badge { Text("$unreadAlerts") } }) {
                                Icon(
                                    Icons.Default.Notifications,
                                    contentDescription = "Editorial Alerts",
                                    tint = if (currentView == CmsView.ALERTS) BrandGold else MaterialTheme.colorScheme.onBackground,
                                )
                            }
                        } else {
                            Icon(
                                Icons.Default.Notifications,
                                contentDescription = "Editorial Alerts",
                                tint = if (currentView == CmsView.ALERTS) BrandGold else MaterialTheme.colorScheme.onBackground,
                            )
                        }
                    }
                    if (profile.role.isReviewer) {
                        IconButton(onClick = {
                            currentView = if (currentView == CmsView.REVIEW) CmsView.HOME else CmsView.REVIEW
                        }) {
                            Icon(
                                Icons.Default.RateReview,
                                contentDescription = "Review Queue",
                                tint = if (currentView == CmsView.REVIEW) BrandGold else MaterialTheme.colorScheme.onBackground,
                            )
                        }
                    }
                    if (profile.role.isCwmManager || profile.capabilities.canManageWriters) {
                        IconButton(onClick = {
                            currentView = if (currentView == CmsView.USERS) CmsView.HOME else CmsView.USERS
                        }) {
                            Icon(
                                Icons.Default.Group,
                                contentDescription = "Manage Writers & Users",
                                tint = if (currentView == CmsView.USERS) BrandGold else MaterialTheme.colorScheme.onBackground,
                            )
                        }
                    }
                    IconButton(onClick = { refreshAllCmsData() }) {
                        Icon(Icons.Default.Refresh, contentDescription = "Refresh CMS")
                    }
                },
            )
        },
        floatingActionButton = {
            if (currentView == CmsView.HOME) {
                FloatingActionButton(
                    onClick = {
                        editingArticle = emptyDraft()
                        lastSavedLabel = null
                        currentView = CmsView.EDITOR
                    },
                    containerColor = BrandGold,
                    contentColor = BrandSlate,
                    shape = RoundedCornerShape(16.dp),
                ) {
                    Icon(Icons.Default.Add, contentDescription = "Compose New Article")
                }
            }
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
        ) {
            // Subtle accent bar / loading progress bar matching Screenshot 1
            if (loadingCms) {
                LinearProgressIndicator(
                    color = BrandGold,
                    trackColor = BrandBurntOrange.copy(alpha = 0.25f),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(2.dp),
                )
            } else {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(2.dp)
                        .background(BrandGold.copy(alpha = 0.55f)),
                )
            }

            bannerErr?.let { err ->
                Card(
                    colors = CardDefaults.cardColors(containerColor = Color(0xFF450A0A)),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 6.dp),
                ) {
                    Text(
                        err,
                        color = Color(0xFFFECACA),
                        modifier = Modifier.padding(10.dp),
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
            }
            bannerMsg?.let { msg ->
                Card(
                    colors = CardDefaults.cardColors(containerColor = Color(0xFF052E16)),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 6.dp),
                ) {
                    Text(
                        msg,
                        color = Color(0xFFBBF7D0),
                        modifier = Modifier.padding(10.dp),
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
            }

            when (currentView) {
                CmsView.HOME -> {
                    Column(modifier = Modifier.fillMaxSize()) {
                        Column(
                            modifier = Modifier.padding(horizontal = 16.dp, vertical = 14.dp),
                            verticalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            // 4 Stat Cards (Total, Published, Pending, Draft) matching Screenshot 1
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                StatCard("Total", "$totalStat", Modifier.weight(1f))
                                StatCard("Published", "$publishedCount", Modifier.weight(1f))
                                StatCard("Pending", "$pendingCount", Modifier.weight(1f))
                                StatCard("Draft", "$draftCount", Modifier.weight(1f))
                            }

                            // Pill Search Bar matching Screenshot 1
                            Surface(
                                shape = RoundedCornerShape(24.dp),
                                color = MaterialTheme.colorScheme.surface,
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(horizontal = 16.dp, vertical = 12.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Icon(
                                        Icons.Default.Search,
                                        contentDescription = null,
                                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                        modifier = Modifier.size(18.dp),
                                    )
                                    Spacer(modifier = Modifier.width(10.dp))
                                    Box(modifier = Modifier.weight(1f)) {
                                        if (artSearch.isEmpty()) {
                                            Text(
                                                "Search articles...",
                                                style = MaterialTheme.typography.bodyMedium,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                            )
                                        }
                                        BasicTextField(
                                            value = artSearch,
                                            onValueChange = {
                                                artSearch = it
                                                artPage = 1
                                                refreshArticlesPage(1)
                                            },
                                            singleLine = true,
                                            textStyle = TextStyle(
                                                color = MaterialTheme.colorScheme.onSurface,
                                                fontSize = 14.sp,
                                            ),
                                            cursorBrush = SolidColor(BrandGold),
                                            modifier = Modifier.fillMaxWidth(),
                                        )
                                    }
                                    if (artSearch.isNotEmpty()) {
                                        Icon(
                                            Icons.Default.Clear,
                                            contentDescription = "Clear",
                                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                            modifier = Modifier
                                                .size(18.dp)
                                                .clickable {
                                                    artSearch = ""
                                                    artPage = 1
                                                    refreshArticlesPage(1)
                                                },
                                        )
                                    }
                                }
                            }

                            // Status Filter Pills matching Screenshot 1
                            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                items(
                                    listOf(
                                        "all" to "All",
                                        "published" to "Published",
                                        "pending" to "Pending",
                                        "draft" to "Draft",
                                        "rejected" to "Rejected",
                                    ),
                                ) { (key, label) ->
                                    val selected = artStatusFilter == key
                                    Surface(
                                        shape = RoundedCornerShape(10.dp),
                                        color = if (selected) BrandBurntOrange else MaterialTheme.colorScheme.surface,
                                        border = if (selected) null else BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                                        modifier = Modifier.clickable {
                                            artStatusFilter = key
                                            artPage = 1
                                            refreshArticlesPage(1)
                                        },
                                    ) {
                                        Text(
                                            text = label,
                                            style = MaterialTheme.typography.labelLarge,
                                            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                                            color = if (selected) Color(0xFFFFEDD5) else MaterialTheme.colorScheme.onSurfaceVariant,
                                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 7.dp),
                                        )
                                    }
                                }
                            }

                            // Submissions Header + Date / Title Sort Pills matching Screenshot 1
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    text = "My Submissions (${articles.size})",
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.Bold,
                                    color = MaterialTheme.colorScheme.onBackground,
                                )
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    SortTogglePill(
                                        label = "Date",
                                        selected = artSortBy == "modified",
                                        onClick = {
                                            artSortBy = "modified"
                                            artSortOrder = "DESC"
                                            refreshArticlesPage(1)
                                        },
                                    )
                                    SortTogglePill(
                                        label = "Title",
                                        selected = artSortBy == "title",
                                        onClick = {
                                            artSortBy = "title"
                                            artSortOrder = "ASC"
                                            refreshArticlesPage(1)
                                        },
                                    )
                                }
                            }
                        }

                        // Submissions + Offline Local Drafts List
                        LazyColumn(
                            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 88.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                            modifier = Modifier.weight(1f),
                        ) {
                            if (localDrafts.isNotEmpty()) {
                                items(localDrafts, key = { "local_${it.localId}" }) { draft ->
                                    Surface(
                                        shape = RoundedCornerShape(14.dp),
                                        color = MaterialTheme.colorScheme.surface,
                                        border = BorderStroke(1.dp, BrandGold.copy(alpha = 0.4f)),
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clickable {
                                                editingArticle = draft
                                                currentView = CmsView.EDITOR
                                            },
                                    ) {
                                        Row(
                                            modifier = Modifier.padding(14.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                        ) {
                                            Column(modifier = Modifier.weight(1f)) {
                                                Text(
                                                    draft.title.ifBlank { "Untitled Offline Draft" },
                                                    fontWeight = FontWeight.Bold,
                                                    maxLines = 1,
                                                    overflow = TextOverflow.Ellipsis,
                                                )
                                                Text(
                                                    "Offline Auto-Save · ${draft.updatedAt}",
                                                    style = MaterialTheme.typography.labelSmall,
                                                    color = BrandGold,
                                                )
                                            }
                                            Text(
                                                "Resume",
                                                style = MaterialTheme.typography.labelMedium,
                                                color = BrandGold,
                                                fontWeight = FontWeight.Bold,
                                            )
                                        }
                                    }
                                }
                            }

                            if (!loadingCms && articles.isEmpty() && localDrafts.isEmpty()) {
                                item {
                                    Box(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .padding(vertical = 36.dp),
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        Text(
                                            "No submissions yet. Tap + to compose an article.",
                                            style = MaterialTheme.typography.bodyMedium,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    }
                                }
                            } else {
                                items(articles, key = { it.localId }) { art ->
                                    Surface(
                                        shape = RoundedCornerShape(14.dp),
                                        color = MaterialTheme.colorScheme.surface,
                                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                                        modifier = Modifier.fillMaxWidth(),
                                    ) {
                                        Column(
                                            modifier = Modifier.padding(14.dp),
                                            verticalArrangement = Arrangement.spacedBy(8.dp),
                                        ) {
                                            Row(verticalAlignment = Alignment.CenterVertically) {
                                                Text(
                                                    art.title.ifBlank { "Untitled" },
                                                    fontWeight = FontWeight.Bold,
                                                    modifier = Modifier.weight(1f),
                                                    maxLines = 2,
                                                    overflow = TextOverflow.Ellipsis,
                                                )
                                                Spacer(modifier = Modifier.width(8.dp))
                                                StatusPill(art.status)
                                            }
                                            art.rejectionReason?.let { reason ->
                                                Text(
                                                    "Revision Note: $reason",
                                                    color = Color(0xFFFCA5A5),
                                                    style = MaterialTheme.typography.bodySmall,
                                                )
                                            }
                                            Text(
                                                "Updated ${art.updatedAt.substringBefore("T")} · Comments: ${art.editorialComments.size}",
                                                style = MaterialTheme.typography.labelSmall,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                            )
                                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                                OutlinedButton(onClick = {
                                                    editingArticle = art
                                                    currentView = CmsView.EDITOR
                                                }) {
                                                    Icon(Icons.Default.Edit, contentDescription = null, modifier = Modifier.size(16.dp))
                                                    Spacer(modifier = Modifier.width(4.dp))
                                                    Text("Edit")
                                                }
                                                OutlinedButton(onClick = { previewArticle = art }) {
                                                    Icon(Icons.Default.Preview, contentDescription = null, modifier = Modifier.size(16.dp))
                                                    Spacer(modifier = Modifier.width(4.dp))
                                                    Text("Preview & History")
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        if (artTotalPages > 1) {
                            Row(
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 16.dp, vertical = 6.dp),
                            ) {
                                TextButton(
                                    enabled = artPage > 1,
                                    onClick = {
                                        artPage -= 1
                                        refreshArticlesPage(artPage)
                                    },
                                ) { Text("Previous") }
                                Text("Page $artPage / $artTotalPages", style = MaterialTheme.typography.labelMedium)
                                TextButton(
                                    enabled = artPage < artTotalPages,
                                    onClick = {
                                        artPage += 1
                                        refreshArticlesPage(artPage)
                                    },
                                ) { Text("Next") }
                            }
                        }
                    }
                }

                CmsView.EDITOR -> {
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .verticalScroll(rememberScrollState())
                            .padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                if (editingArticle.wpPostId != null) "Edit Article" else "Compose New Article",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.weight(1f),
                            )
                            lastSavedLabel?.let { lbl ->
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Icon(
                                        Icons.Default.CloudDone,
                                        contentDescription = null,
                                        modifier = Modifier.size(16.dp),
                                        tint = Color(0xFF4ADE80),
                                    )
                                    Spacer(modifier = Modifier.width(4.dp))
                                    Text(lbl, style = MaterialTheme.typography.labelSmall, color = Color(0xFF4ADE80))
                                }
                            }
                        }

                        OutlinedTextField(
                            value = editingArticle.title,
                            onValueChange = { editingArticle = editingArticle.copy(title = it) },
                            label = { Text("Article Title (Nepali or English) *") },
                            modifier = Modifier.fillMaxWidth(),
                        )

                        OutlinedTextField(
                            value = editingArticle.excerpt,
                            onValueChange = { editingArticle = editingArticle.copy(excerpt = it) },
                            label = { Text("Short Summary / Excerpt") },
                            minLines = 2,
                            modifier = Modifier.fillMaxWidth(),
                        )

                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(
                                enabled = !uploadingMedia,
                                onClick = {
                                    insertIntoBodyNext = false
                                    mediaUploadLauncher.launch("image/*")
                                },
                            ) {
                                Icon(Icons.Default.Image, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(modifier = Modifier.width(6.dp))
                                Text(if (editingArticle.featuredImageUrl != null) "Change Featured Image" else "Set Featured Image")
                            }
                            OutlinedButton(
                                enabled = !uploadingMedia,
                                onClick = {
                                    insertIntoBodyNext = true
                                    mediaUploadLauncher.launch("image/*")
                                },
                            ) {
                                Icon(Icons.Default.PhotoLibrary, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(modifier = Modifier.width(6.dp))
                                Text("Insert Image in Body")
                            }
                        }

                        editingArticle.featuredImageUrl?.takeIf { it.startsWith("https://") }?.let { url ->
                            AsyncImage(
                                model = url,
                                contentDescription = "Featured image",
                                contentScale = ContentScale.Crop,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(160.dp)
                                    .clip(RoundedCornerShape(12.dp)),
                            )
                        }

                        OutlinedTextField(
                            value = editingArticle.contentHtml,
                            onValueChange = { editingArticle = editingArticle.copy(contentHtml = it) },
                            label = { Text("Article Content (Block HTML / Paragraphs) *") },
                            minLines = 8,
                            modifier = Modifier.fillMaxWidth(),
                        )

                        // Categories (NO Sync button and NO IDs displayed)
                        Text("Categories", fontWeight = FontWeight.Bold)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            uiState.categories.forEach { cat: BlogCategory ->
                                val selected = cat.id in editingArticle.categoryIds
                                FilterChip(
                                    selected = selected,
                                    onClick = {
                                        val nextCats = if (selected) {
                                            editingArticle.categoryIds - cat.id
                                        } else {
                                            editingArticle.categoryIds + cat.id
                                        }
                                        editingArticle = editingArticle.copy(categoryIds = nextCats)
                                    },
                                    label = { Text(cat.name) },
                                )
                            }
                        }

                        Text("Tags & Popular Tags", fontWeight = FontWeight.Bold)
                        if (popularTags.isNotEmpty()) {
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                popularTags.forEach { tag ->
                                    val selected = editingArticle.tagNames.any { it.equals(tag.name, ignoreCase = true) }
                                    FilterChip(
                                        selected = selected,
                                        onClick = {
                                            val next = if (selected) {
                                                editingArticle.tagNames.filterNot { it.equals(tag.name, ignoreCase = true) }
                                            } else {
                                                editingArticle.tagNames + tag.name
                                            }
                                            editingArticle = editingArticle.copy(tagNames = next)
                                        },
                                        label = { Text("#${tag.name}") },
                                    )
                                }
                            }
                        }

                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(
                                value = customTagInput,
                                onValueChange = { customTagInput = it },
                                label = { Text("Add custom tag") },
                                singleLine = true,
                                modifier = Modifier.weight(1f),
                            )
                            OutlinedButton(
                                enabled = customTagInput.isNotBlank(),
                                onClick = {
                                    val clean = customTagInput.trim()
                                    if (clean.isNotEmpty() && editingArticle.tagNames.none { it.equals(clean, true) }) {
                                        editingArticle = editingArticle.copy(tagNames = editingArticle.tagNames + clean)
                                    }
                                    customTagInput = ""
                                },
                            ) { Text("Add") }
                        }

                        if (editingArticle.tagNames.isNotEmpty()) {
                            Text(
                                "Selected tags: ${editingArticle.tagNames.joinToString(", ")}",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }

                        TextButton(onClick = { showSeoSection = !showSeoSection }) {
                            Text(if (showSeoSection) "Hide SEO & Social Meta" else "Show SEO & Social Meta", color = BrandGold)
                        }

                        if (showSeoSection) {
                            OutlinedTextField(
                                value = editingArticle.seoTitle,
                                onValueChange = { editingArticle = editingArticle.copy(seoTitle = it) },
                                label = { Text("SEO Title") },
                                modifier = Modifier.fillMaxWidth(),
                            )
                            OutlinedTextField(
                                value = editingArticle.seoDescription,
                                onValueChange = { editingArticle = editingArticle.copy(seoDescription = it) },
                                label = { Text("Meta Description") },
                                minLines = 2,
                                modifier = Modifier.fillMaxWidth(),
                            )
                            OutlinedTextField(
                                value = editingArticle.focusKeyword,
                                onValueChange = { editingArticle = editingArticle.copy(focusKeyword = it) },
                                label = { Text("Focus Keyword") },
                                modifier = Modifier.fillMaxWidth(),
                            )
                            OutlinedTextField(
                                value = editingArticle.ogTitle,
                                onValueChange = { editingArticle = editingArticle.copy(ogTitle = it) },
                                label = { Text("Social Share Title (Open Graph)") },
                                modifier = Modifier.fillMaxWidth(),
                            )
                            OutlinedTextField(
                                value = editingArticle.ogDescription,
                                onValueChange = { editingArticle = editingArticle.copy(ogDescription = it) },
                                label = { Text("Social Share Description") },
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }

                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                            OutlinedButton(
                                enabled = !savingEditor,
                                onClick = { submitEditorArticle(CmsArticleStatus.DRAFT) },
                                modifier = Modifier.weight(1f),
                            ) {
                                Text("Save Draft")
                            }
                            Button(
                                enabled = !savingEditor,
                                onClick = {
                                    val target = if (profile.role.canPublishDirectly) {
                                        CmsArticleStatus.PUBLISHED
                                    } else {
                                        CmsArticleStatus.PENDING
                                    }
                                    submitEditorArticle(target)
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = BrandGold, contentColor = BrandSlate),
                                modifier = Modifier.weight(1f),
                            ) {
                                Text(
                                    if (profile.role.canPublishDirectly) "Publish" else "Submit for Review",
                                    fontWeight = FontWeight.Bold,
                                )
                            }
                        }
                    }
                }

                CmsView.MEDIA -> {
                    Column(modifier = Modifier.fillMaxSize()) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(16.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text("Media Library (${mediaItems.size})", fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                            Button(
                                enabled = !uploadingMedia,
                                onClick = {
                                    insertIntoBodyNext = false
                                    mediaUploadLauncher.launch("image/*")
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = BrandGold, contentColor = BrandSlate),
                            ) {
                                Text(if (uploadingMedia) "Uploading..." else "Upload Image", fontWeight = FontWeight.Bold)
                            }
                        }
                        LazyColumn(
                            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            items(mediaItems, key = { "${it.id}_${it.url}" }) { item ->
                                Surface(
                                    shape = RoundedCornerShape(14.dp),
                                    color = MaterialTheme.colorScheme.surface,
                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                                    modifier = Modifier.fillMaxWidth(),
                                ) {
                                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                        AsyncImage(
                                            model = item.url,
                                            contentDescription = item.title,
                                            contentScale = ContentScale.Crop,
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .height(150.dp)
                                                .clip(RoundedCornerShape(10.dp)),
                                        )
                                        Text(item.title, fontWeight = FontWeight.SemiBold)
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            OutlinedButton(onClick = {
                                                editingArticle = editingArticle.copy(
                                                    featuredMediaId = item.id,
                                                    featuredImageUrl = item.url,
                                                )
                                                currentView = CmsView.EDITOR
                                                bannerMsg = "Featured image attached to active draft."
                                            }) { Text("Use as Featured") }
                                            OutlinedButton(onClick = {
                                                editingArticle = editingArticle.copy(
                                                    contentHtml = editingArticle.contentHtml + "\n<figure><img src=\"${item.url}\" alt=\"${item.altText}\" /></figure>\n",
                                                )
                                                currentView = CmsView.EDITOR
                                                bannerMsg = "Image inserted into article body."
                                            }) { Text("Insert in Body") }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                CmsView.ALERTS -> {
                    LazyColumn(
                        contentPadding = PaddingValues(16.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        if (notifications.isEmpty()) {
                            item {
                                Text("No editorial alerts yet.", style = MaterialTheme.typography.bodyMedium)
                            }
                        } else {
                            items(notifications, key = { it.id }) { alert ->
                                Surface(
                                    shape = RoundedCornerShape(14.dp),
                                    color = if (alert.read) MaterialTheme.colorScheme.surface else BrandGold.copy(alpha = 0.14f),
                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clickable {
                                            scope.launch {
                                                cmsRepo.markNotificationRead(alert.id)
                                                notifications = notifications.map {
                                                    if (it.id == alert.id) it.copy(read = true) else it
                                                }
                                            }
                                            alert.articleId?.let { id ->
                                                articles.find { it.wpPostId == id }?.let { previewArticle = it }
                                            }
                                        },
                                ) {
                                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            Text(alert.title, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                                            if (!alert.read) {
                                                Box(
                                                    modifier = Modifier
                                                        .size(8.dp)
                                                        .clip(CircleShape)
                                                        .background(BrandGold),
                                                )
                                            }
                                        }
                                        Text(alert.message, style = MaterialTheme.typography.bodySmall)
                                        Text(
                                            "${alert.actorName} · ${alert.createdAt.substringBefore("T")}",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                CmsView.REVIEW -> {
                    LazyColumn(
                        contentPadding = PaddingValues(16.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        if (pendingQueue.isEmpty()) {
                            item {
                                Text("No articles currently pending editorial review.")
                            }
                        } else {
                            items(pendingQueue, key = { it.localId }) { pending ->
                                Surface(
                                    shape = RoundedCornerShape(14.dp),
                                    color = MaterialTheme.colorScheme.surface,
                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                                    modifier = Modifier.fillMaxWidth(),
                                ) {
                                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                        Text(pending.title.ifBlank { "Untitled" }, fontWeight = FontWeight.Bold)
                                        Text(
                                            "By ${pending.authorName ?: "Writer"} · ${pending.updatedAt.substringBefore("T")}",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                            OutlinedButton(onClick = { previewArticle = pending }) {
                                                Text("Preview")
                                            }
                                            Button(
                                                enabled = !savingEditor,
                                                onClick = {
                                                    val id = pending.wpPostId ?: return@Button
                                                    scope.launch {
                                                        savingEditor = true
                                                        runCatching { cmsRepo.reviewArticle(id, "publish") }
                                                            .onSuccess {
                                                                bannerMsg = "Article approved and published."
                                                                refreshAllCmsData()
                                                            }
                                                            .onFailure { bannerErr = it.message }
                                                        savingEditor = false
                                                    }
                                                },
                                                colors = ButtonDefaults.buttonColors(containerColor = BrandGold, contentColor = BrandSlate),
                                            ) {
                                                Icon(Icons.Default.Check, contentDescription = null, modifier = Modifier.size(16.dp))
                                                Spacer(modifier = Modifier.width(4.dp))
                                                Text("Approve & Publish")
                                            }
                                            OutlinedButton(
                                                enabled = !savingEditor,
                                                onClick = {
                                                    reviewRejectTarget = pending
                                                    reviewRejectReason = ""
                                                },
                                            ) {
                                                Text("Request Revision / Reject")
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                CmsView.USERS -> {
                    CwmUsersTab(cmsRepo = cmsRepo, currentUserId = profile.id)
                }
            }
        }
    }

    // Article Preview, Editorial Comments & Submission History Dialog
    previewArticle?.let { target ->
        AlertDialog(
            onDismissRequest = { previewArticle = null },
            title = { Text(target.title.ifBlank { "Article Preview" }) },
            text = {
                Column(
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    StatusPill(target.status)
                    Text(
                        text = Html.fromHtml(target.contentHtml, Html.FROM_HTML_MODE_COMPACT).toString().trim(),
                        style = MaterialTheme.typography.bodySmall,
                    )
                    HorizontalDivider()
                    Text("Editorial Comments (${target.editorialComments.size})", fontWeight = FontWeight.Bold)
                    target.editorialComments.forEach { c ->
                        Text("${c.authorName} (${c.authorRole}): ${c.message}", style = MaterialTheme.typography.bodySmall)
                    }
                    if (target.wpPostId != null) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            OutlinedTextField(
                                value = editorialCommentText,
                                onValueChange = { editorialCommentText = it },
                                placeholder = { Text("Add editorial note...") },
                                modifier = Modifier.weight(1f),
                            )
                            IconButton(
                                enabled = editorialCommentText.isNotBlank(),
                                onClick = {
                                    val postId = target.wpPostId
                                    val note = editorialCommentText.trim()
                                    scope.launch {
                                        runCatching { cmsRepo.postEditorialComment(postId, note) }
                                            .onSuccess { updatedComments ->
                                                editorialCommentText = ""
                                                previewArticle = target.copy(editorialComments = updatedComments)
                                                refreshAllCmsData()
                                            }
                                            .onFailure { bannerErr = it.message }
                                    }
                                },
                            ) {
                                Icon(Icons.AutoMirrored.Filled.Send, contentDescription = "Send Note", tint = BrandGold)
                            }
                        }
                    }
                    HorizontalDivider()
                    Text("Submission History (${target.submissionHistory.size})", fontWeight = FontWeight.Bold)
                    target.submissionHistory.forEach { ev ->
                        Text(
                            "${ev.createdAt.substringBefore("T")} · ${ev.actorName}: ${ev.type} (${ev.statusAfter})${if (ev.note.isNotBlank()) " — ${ev.note}" else ""}",
                            style = MaterialTheme.typography.labelSmall,
                        )
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    editingArticle = target
                    previewArticle = null
                    currentView = CmsView.EDITOR
                }) { Text("Edit in Studio") }
            },
            dismissButton = {
                TextButton(onClick = { previewArticle = null }) { Text("Close") }
            },
        )
    }

    conflictState?.let { conflict ->
        AlertDialog(
            onDismissRequest = { conflictState = null },
            title = { Text("Conflicting Edits Detected") },
            text = { Text(conflict.message) },
            confirmButton = {
                Button(
                    onClick = {
                        val srv = conflict.serverArticle
                        conflictState = null
                        if (srv != null) {
                            editingArticle = srv
                            bannerMsg = "Loaded latest server version."
                        }
                    },
                ) { Text("Keep Server Version") }
            },
            dismissButton = {
                TextButton(
                    onClick = {
                        conflictState = null
                        submitEditorArticle(editingArticle.status, forceOverwrite = true)
                    },
                ) { Text("Overwrite with Mine") }
            },
        )
    }

    reviewRejectTarget?.let { target ->
        AlertDialog(
            onDismissRequest = { reviewRejectTarget = null },
            title = { Text("Request Revision / Reject") },
            text = {
                OutlinedTextField(
                    value = reviewRejectReason,
                    onValueChange = { reviewRejectReason = it },
                    label = { Text("Editorial feedback for author") },
                    minLines = 3,
                    modifier = Modifier.fillMaxWidth(),
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        val postId = target.wpPostId ?: return@Button
                        val reason = reviewRejectReason.trim()
                        reviewRejectTarget = null
                        scope.launch {
                            runCatching { cmsRepo.reviewArticle(postId, "reject", reason) }
                                .onSuccess {
                                    bannerMsg = "Sent feedback to author."
                                    refreshAllCmsData()
                                }
                                .onFailure { bannerErr = it.message }
                        }
                    },
                ) { Text("Submit Feedback") }
            },
            dismissButton = {
                TextButton(onClick = { reviewRejectTarget = null }) { Text("Cancel") }
            },
        )
    }
}

@Composable
private fun StatCard(title: String, value: String, modifier: Modifier = Modifier) {
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        modifier = modifier,
    ) {
        Column(modifier = Modifier.padding(horizontal = 12.dp, vertical = 12.dp)) {
            Text(
                text = value,
                fontSize = 20.sp,
                fontWeight = FontWeight.ExtraBold,
                color = BrandGold,
            )
            Spacer(modifier = Modifier.height(2.dp))
            Text(
                text = title,
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
            )
        }
    }
}

@Composable
private fun SortTogglePill(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
) {
    Surface(
        shape = RoundedCornerShape(10.dp),
        color = if (selected) BrandBurntOrange else MaterialTheme.colorScheme.surface,
        border = if (selected) null else BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        modifier = Modifier.clickable(onClick = onClick),
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelMedium,
            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
            color = if (selected) Color(0xFFFFEDD5) else MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
        )
    }
}

@Composable
private fun StatusPill(status: CmsArticleStatus) {
    val bg = when (status) {
        CmsArticleStatus.PUBLISHED -> Color(0xFF14532D)
        CmsArticleStatus.PENDING -> BrandBurntOrange
        CmsArticleStatus.REJECTED -> Color(0xFF7F1D1D)
        else -> Color(0xFF1E293B)
    }
    Surface(color = bg, shape = RoundedCornerShape(8.dp)) {
        Text(
            text = status.label,
            style = MaterialTheme.typography.labelSmall,
            color = Color.White,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
        )
    }
}
