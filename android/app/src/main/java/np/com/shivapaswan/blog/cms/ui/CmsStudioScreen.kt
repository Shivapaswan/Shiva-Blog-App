package np.com.shivapaswan.blog.cms.ui

import android.net.Uri
import android.text.Html
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Article
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.CloudDone
import androidx.compose.material.icons.filled.Dashboard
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
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.ScrollableTabRow
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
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
import np.com.shivapaswan.blog.ui.theme.BrandGold
import np.com.shivapaswan.blog.ui.theme.BrandSlate
import np.com.shivapaswan.blog.ui.viewmodel.MainViewModel
import np.com.shivapaswan.blog.ui.viewmodel.ReaderUiState
import np.com.shivapaswan.blog.worker.DraftSyncWorker
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private enum class CmsTab(val label: String) {
    DASHBOARD("Dashboard"),
    EDITOR("Editor"),
    ARTICLES("Articles"),
    MEDIA("Media"),
    ALERTS("Alerts"),
    REVIEW("Review"),
    USERS("Users"),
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
            topBar = {
                TopAppBar(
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
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("Sign in to access Shiva Blog CMS Studio", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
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
            topBar = {
                TopAppBar(
                    title = { Text("Writer Onboarding") },
                    navigationIcon = {
                        IconButton(onClick = onBack) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                        }
                    },
                )
            },
        ) { padding ->
            Box(modifier = Modifier.fillMaxSize().padding(padding)) {
                WriterApplyView(
                    profile = profile,
                    cmsRepo = cmsRepo,
                    onApprovedRefresh = { viewModel.refreshSecurityPanels() },
                )
            }
        }
        return
    }

    val availableTabs = remember(profile.role, profile.capabilities) {
        buildList {
            add(CmsTab.DASHBOARD)
            add(CmsTab.EDITOR)
            add(CmsTab.ARTICLES)
            add(CmsTab.MEDIA)
            add(CmsTab.ALERTS)
            if (profile.role.isReviewer) add(CmsTab.REVIEW)
            if (profile.role.isCwmManager || profile.capabilities.canManageWriters) add(CmsTab.USERS)
        }
    }

    var currentTab by remember { mutableStateOf(CmsTab.DASHBOARD) }
    var articles by remember { mutableStateOf<List<CmsArticle>>(emptyList()) }
    var pendingQueue by remember { mutableStateOf<List<CmsArticle>>(emptyList()) }
    var localDrafts by remember { mutableStateOf<List<CmsArticle>>(emptyList()) }
    var mediaItems by remember { mutableStateOf<List<CmsMediaItem>>(emptyList()) }
    var popularTags by remember { mutableStateOf<List<PopularTag>>(emptyList()) }
    var notifications by remember { mutableStateOf<List<CmsNotificationItem>>(emptyList()) }
    var loadingCms by remember { mutableStateOf(true) }
    var bannerMsg by remember { mutableStateOf<String?>(null) }
    var bannerErr by remember { mutableStateOf<String?>(null) }

    // Articles filter, sort, pagination & preview state
    var artSearch by remember { mutableStateOf("") }
    var artStatusFilter by remember { mutableStateOf("all") }
    var artCategoryFilter by remember { mutableStateOf<Int?>(null) }
    var artSortBy by remember { mutableStateOf("modified") }
    var artSortOrder by remember { mutableStateOf("DESC") }
    var artPage by remember { mutableIntStateOf(1) }
    var artTotalPages by remember { mutableIntStateOf(1) }
    var previewArticle by remember { mutableStateOf<CmsArticle?>(null) }
    var editorialCommentText by remember { mutableStateOf("") }

    // Editor state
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

    fun refreshLocalDrafts() {
        scope.launch {
            localDrafts = dao.getAllDrafts().map(CmsArticle::fromEntity)
        }
    }

    fun refreshArticlesPage(targetPage: Int = artPage) {
        scope.launch {
            runCatching {
                cmsRepo.fetchManagedArticles(
                    page = targetPage,
                    perPage = 20,
                    status = artStatusFilter.takeIf { it != "all" },
                    categoryId = artCategoryFilter,
                    search = artSearch.takeIf { it.isNotBlank() },
                    orderBy = artSortBy,
                    order = artSortOrder,
                )
            }.onSuccess { (list, _, totalPages) ->
                articles = list
                artTotalPages = totalPages.coerceAtLeast(1)
            }.onFailure {
                bannerErr = it.message
            }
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
                    categoryId = artCategoryFilter,
                    search = artSearch.takeIf { it.isNotBlank() },
                    orderBy = artSortBy,
                    order = artSortOrder,
                )
            }.onSuccess { (list, _, totalPages) ->
                articles = list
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

    // Debounced automatic draft saving (local Room + offline queue)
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
                refreshAllCmsData()
            } catch (conflict: CmsConflictException) {
                conflictState = conflict
            } catch (e: Exception) {
                // Keep in local Room queue for offline auto-sync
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

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Shiva Blog CMS") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
                actions = {
                    IconButton(onClick = { refreshAllCmsData() }) {
                        Icon(Icons.Default.Refresh, contentDescription = "Refresh CMS")
                    }
                },
            )
        },
        bottomBar = {
            if (availableTabs.size <= 5) {
                NavigationBar {
                    availableTabs.forEach { tab ->
                        NavigationBarItem(
                            selected = currentTab == tab,
                            onClick = { currentTab = tab },
                            icon = {
                                val icon = when (tab) {
                                    CmsTab.DASHBOARD -> Icons.Default.Dashboard
                                    CmsTab.EDITOR -> Icons.Default.Edit
                                    CmsTab.ARTICLES -> Icons.Default.Article
                                    CmsTab.MEDIA -> Icons.Default.PhotoLibrary
                                    CmsTab.ALERTS -> Icons.Default.Notifications
                                    CmsTab.REVIEW -> Icons.Default.RateReview
                                    CmsTab.USERS -> Icons.Default.Group
                                }
                                if (tab == CmsTab.ALERTS && unreadAlerts > 0) {
                                    BadgedBox(badge = { Badge { Text("$unreadAlerts") } }) {
                                        Icon(icon, contentDescription = tab.label)
                                    }
                                } else {
                                    Icon(icon, contentDescription = tab.label)
                                }
                            },
                            label = { Text(tab.label, maxLines = 1) },
                        )
                    }
                }
            } else {
                ScrollableTabRow(selectedTabIndex = availableTabs.indexOf(currentTab).coerceAtLeast(0)) {
                    availableTabs.forEach { tab ->
                        Tab(
                            selected = currentTab == tab,
                            onClick = { currentTab = tab },
                            text = {
                                Text(
                                    if (tab == CmsTab.ALERTS && unreadAlerts > 0) "${tab.label} ($unreadAlerts)" else tab.label,
                                )
                            },
                        )
                    }
                }
            }
        },
    ) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding)) {
            bannerErr?.let { err ->
                Card(
                    colors = CardDefaults.cardColors(containerColor = Color(0xFFFEE2E2)),
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
                ) {
                    Text(err, color = Color(0xFF991B1B), modifier = Modifier.padding(10.dp), style = MaterialTheme.typography.bodySmall)
                }
            }
            bannerMsg?.let { msg ->
                Card(
                    colors = CardDefaults.cardColors(containerColor = Color(0xFFDCFCE7)),
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
                ) {
                    Text(msg, color = Color(0xFF166534), modifier = Modifier.padding(10.dp), style = MaterialTheme.typography.bodySmall)
                }
            }

            when (currentTab) {
                CmsTab.DASHBOARD -> {
                    val publishedCount = articles.count { it.status == CmsArticleStatus.PUBLISHED }
                    val pendingCount = articles.count { it.status == CmsArticleStatus.PENDING }
                    val draftCount = articles.count { it.status == CmsArticleStatus.DRAFT } + localDrafts.size

                    LazyColumn(
                        contentPadding = PaddingValues(16.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        item {
                            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                                StatCard("Published", "$publishedCount", Modifier.weight(1f))
                                StatCard("Pending", "$pendingCount", Modifier.weight(1f))
                                StatCard("Drafts", "$draftCount", Modifier.weight(1f))
                            }
                        }

                        item {
                            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                                Button(
                                    onClick = {
                                        editingArticle = emptyDraft()
                                        lastSavedLabel = null
                                        currentTab = CmsTab.EDITOR
                                    },
                                    colors = ButtonDefaults.buttonColors(containerColor = BrandGold, contentColor = BrandSlate),
                                    modifier = Modifier.weight(1f),
                                ) {
                                    Icon(Icons.Default.Add, contentDescription = null)
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text("New Article", fontWeight = FontWeight.Bold)
                                }
                                OutlinedButton(
                                    onClick = { currentTab = CmsTab.ARTICLES },
                                    modifier = Modifier.weight(1f),
                                ) {
                                    Text("My Articles")
                                }
                            }
                        }

                        if (localDrafts.isNotEmpty()) {
                            item {
                                Text("Offline Local Drafts (${localDrafts.size})", fontWeight = FontWeight.Bold)
                            }
                            items(localDrafts, key = { it.localId }) { draft ->
                                Card(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clickable {
                                            editingArticle = draft
                                            currentTab = CmsTab.EDITOR
                                        },
                                ) {
                                    Row(modifier = Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(draft.title.ifBlank { "Untitled Draft" }, fontWeight = FontWeight.Bold)
                                            Text(
                                                "Queued locally · ${draft.updatedAt}",
                                                style = MaterialTheme.typography.labelSmall,
                                                color = BrandGold,
                                            )
                                        }
                                        TextButton(onClick = {
                                            editingArticle = draft
                                            currentTab = CmsTab.EDITOR
                                        }) { Text("Resume") }
                                    }
                                }
                            }
                        }

                        item {
                            Text("Recent Articles", fontWeight = FontWeight.Bold)
                        }
                        if (loadingCms && articles.isEmpty()) {
                            item {
                                Box(modifier = Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
                                    CircularProgressIndicator(color = BrandGold)
                                }
                            }
                        } else {
                            items(articles.take(6), key = { it.localId }) { art ->
                                Card(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clickable { previewArticle = art },
                                ) {
                                    Column(modifier = Modifier.padding(12.dp)) {
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            Text(
                                                art.title.ifBlank { "Untitled" },
                                                fontWeight = FontWeight.SemiBold,
                                                modifier = Modifier.weight(1f),
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis,
                                            )
                                            StatusPill(art.status)
                                        }
                                        Text(
                                            art.updatedAt.substringBefore("T"),
                                            style = MaterialTheme.typography.labelSmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                CmsTab.EDITOR -> {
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
                                    Icon(Icons.Default.CloudDone, contentDescription = null, modifier = Modifier.size(16.dp), tint = Color(0xFF16A34A))
                                    Spacer(modifier = Modifier.width(4.dp))
                                    Text(lbl, style = MaterialTheme.typography.labelSmall, color = Color(0xFF16A34A))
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

                        // Media & Content image insertion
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

                        // Popular Tags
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
                            Text(if (showSeoSection) "Hide SEO & Social Meta" else "Show SEO & Social Meta")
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

                CmsTab.ARTICLES -> {
                    Column(modifier = Modifier.fillMaxSize()) {
                        Column(
                            modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            OutlinedTextField(
                                value = artSearch,
                                onValueChange = {
                                    artSearch = it
                                    artPage = 1
                                },
                                placeholder = { Text("Search my articles...") },
                                leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
                                trailingIcon = {
                                    IconButton(onClick = { refreshArticlesPage(1) }) {
                                        Icon(Icons.Default.Refresh, contentDescription = "Apply Search")
                                    }
                                },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth(),
                            )

                            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                listOf("all" to "All", "draft" to "Draft", "pending" to "Pending", "published" to "Published", "rejected" to "Rejected")
                                    .forEach { (key, label) ->
                                        FilterChip(
                                            selected = artStatusFilter == key,
                                            onClick = {
                                                artStatusFilter = key
                                                artPage = 1
                                                refreshArticlesPage(1)
                                            },
                                            label = { Text(label) },
                                        )
                                    }
                            }

                            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                FilterChip(
                                    selected = artSortBy == "modified",
                                    onClick = {
                                        artSortBy = "modified"
                                        artSortOrder = "DESC"
                                        refreshArticlesPage(1)
                                    },
                                    label = { Text("Sort: Date") },
                                )
                                FilterChip(
                                    selected = artSortBy == "title",
                                    onClick = {
                                        artSortBy = "title"
                                        artSortOrder = "ASC"
                                        refreshArticlesPage(1)
                                    },
                                    label = { Text("Sort: Title") },
                                )
                                FilterChip(
                                    selected = artCategoryFilter != null,
                                    onClick = {
                                        artCategoryFilter = if (artCategoryFilter == null) {
                                            uiState.categories.firstOrNull()?.id
                                        } else {
                                            val idx = uiState.categories.indexOfFirst { it.id == artCategoryFilter }
                                            uiState.categories.getOrNull(idx + 1)?.id
                                        }
                                        artPage = 1
                                        refreshArticlesPage(1)
                                    },
                                    label = {
                                        val catName = uiState.categories.find { it.id == artCategoryFilter }?.name
                                        Text(if (catName != null) "Category: $catName" else "Category: All")
                                    },
                                )
                            }
                        }

                        LazyColumn(
                            contentPadding = PaddingValues(16.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                            modifier = Modifier.weight(1f),
                        ) {
                            if (articles.isEmpty()) {
                                item {
                                    Text("No matching articles found.", style = MaterialTheme.typography.bodyMedium)
                                }
                            } else {
                                items(articles, key = { it.localId }) { art ->
                                    Card(modifier = Modifier.fillMaxWidth()) {
                                        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                            Row(verticalAlignment = Alignment.CenterVertically) {
                                                Text(
                                                    art.title.ifBlank { "Untitled" },
                                                    fontWeight = FontWeight.Bold,
                                                    modifier = Modifier.weight(1f),
                                                )
                                                StatusPill(art.status)
                                            }
                                            art.rejectionReason?.let { reason ->
                                                Text("Revision Note: $reason", color = Color(0xFFB91C1C), style = MaterialTheme.typography.bodySmall)
                                            }
                                            Text(
                                                "Updated ${art.updatedAt.substringBefore("T")} · Comments: ${art.editorialComments.size} · Events: ${art.submissionHistory.size}",
                                                style = MaterialTheme.typography.labelSmall,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                            )
                                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                                OutlinedButton(onClick = {
                                                    editingArticle = art
                                                    currentTab = CmsTab.EDITOR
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

                        Row(
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp),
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

                CmsTab.MEDIA -> {
                    Column(modifier = Modifier.fillMaxSize()) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(16.dp),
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
                                Card(modifier = Modifier.fillMaxWidth()) {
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
                                                currentTab = CmsTab.EDITOR
                                                bannerMsg = "Featured image attached to active draft."
                                            }) { Text("Use as Featured") }
                                            OutlinedButton(onClick = {
                                                editingArticle = editingArticle.copy(
                                                    contentHtml = editingArticle.contentHtml + "\n<figure><img src=\"${item.url}\" alt=\"${item.altText}\" /></figure>\n",
                                                )
                                                currentTab = CmsTab.EDITOR
                                                bannerMsg = "Image inserted into article body."
                                            }) { Text("Insert in Body") }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                CmsTab.ALERTS -> {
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
                                Card(
                                    colors = CardDefaults.cardColors(
                                        containerColor = if (alert.read) MaterialTheme.colorScheme.surface else BrandGold.copy(alpha = 0.12f),
                                    ),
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

                CmsTab.REVIEW -> {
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
                                Card(modifier = Modifier.fillMaxWidth()) {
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

                CmsTab.USERS -> {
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
                    currentTab = CmsTab.EDITOR
                }) { Text("Edit in Studio") }
            },
            dismissButton = {
                TextButton(onClick = { previewArticle = null }) { Text("Close") }
            },
        )
    }

    // Revision Conflict Resolution Dialog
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

    // Review Rejection Dialog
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
    Card(modifier = modifier) {
        Column(modifier = Modifier.padding(12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(value, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.ExtraBold, color = BrandGold)
            Text(title, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun StatusPill(status: CmsArticleStatus) {
    val bg = when (status) {
        CmsArticleStatus.PUBLISHED -> Color(0xFFDCFCE7)
        CmsArticleStatus.PENDING -> Color(0xFFFEF3C7)
        CmsArticleStatus.REJECTED -> Color(0xFFFEE2E2)
        else -> Color(0xFFE2E8F0)
    }
    Surface(color = bg, shape = RoundedCornerShape(10.dp)) {
        Text(
            text = status.label,
            style = MaterialTheme.typography.labelSmall,
            color = BrandSlate,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
        )
    }
}
