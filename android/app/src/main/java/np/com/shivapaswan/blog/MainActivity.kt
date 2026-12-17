package np.com.shivapaswan.blog

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Bookmarks
import androidx.compose.material.icons.filled.GridView
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import np.com.shivapaswan.blog.cms.ui.CmsStudioScreen
import np.com.shivapaswan.blog.data.model.BlogArticle
import np.com.shivapaswan.blog.ui.screens.AppSettingsScreen
import np.com.shivapaswan.blog.ui.screens.ArticleDetailScreen
import np.com.shivapaswan.blog.ui.screens.AuthAccountScreen
import np.com.shivapaswan.blog.ui.screens.CategoriesPortalsScreen
import np.com.shivapaswan.blog.ui.screens.HomeFeedScreen
import np.com.shivapaswan.blog.ui.screens.JobsVacanciesScreen
import np.com.shivapaswan.blog.ui.screens.NotificationsAlertsScreen
import np.com.shivapaswan.blog.ui.screens.ProfileTabScreen
import np.com.shivapaswan.blog.ui.screens.ResultsLookupScreen
import np.com.shivapaswan.blog.ui.screens.SavedOfflineScreen
import np.com.shivapaswan.blog.ui.screens.SearchScreen
import np.com.shivapaswan.blog.ui.theme.BrandBurntOrange
import np.com.shivapaswan.blog.ui.theme.BrandDarkNavBar
import np.com.shivapaswan.blog.ui.theme.BrandGold
import np.com.shivapaswan.blog.ui.theme.ShivaBlogTheme
import np.com.shivapaswan.blog.ui.viewmodel.MainViewModel

private sealed interface AppRoute {
    data object Tabs : AppRoute
    data class ArticleDetail(val article: BlogArticle) : AppRoute
    data object AuthAccount : AppRoute
    data object CmsStudio : AppRoute
    data object Notifications : AppRoute
    data object AppSettings : AppRoute
    data class ResultsPortal(val initialBoard: String = "SEE") : AppRoute
    data object JobsList : AppRoute
}

class MainActivity : ComponentActivity() {
    private val viewModel: MainViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val initialLinkQuery = extractSearchFromIntent(intent)
        if (!initialLinkQuery.isNullOrBlank()) {
            viewModel.updateSearch(initialLinkQuery)
        }
        setContent {
            ShivaBlogAppRoot(viewModel = viewModel)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        val query = extractSearchFromIntent(intent)
        if (!query.isNullOrBlank()) {
            viewModel.updateSearch(query)
        }
    }

    private fun extractSearchFromIntent(intent: Intent?): String? {
        val data = intent?.data ?: return null
        val q = data.getQueryParameter("s")
        if (!q.isNullOrBlank()) return q
        val slug = data.lastPathSegment?.replace('-', ' ')?.trim()
        return slug?.takeIf { it.length >= 3 && !it.equals("blog", true) }
    }
}

@Composable
private fun ShivaBlogAppRoot(viewModel: MainViewModel) {
    val uiState by viewModel.uiState.collectAsState()
    var selectedTab by remember { mutableIntStateOf(0) }
    var backStack by remember { mutableStateOf<List<AppRoute>>(listOf(AppRoute.Tabs)) }
    val currentRoute = backStack.last()

    fun pushRoute(route: AppRoute) {
        if (backStack.lastOrNull() != route) {
            backStack = backStack + route
        }
    }

    fun popRoute() {
        if (backStack.size > 1) {
            backStack = backStack.dropLast(1)
        }
    }

    BackHandler(enabled = backStack.size > 1) {
        popRoute()
    }

    ShivaBlogTheme(themeMode = uiState.themeMode) {
        when (currentRoute) {
            is AppRoute.ArticleDetail -> {
                val art = currentRoute.article
                ArticleDetailScreen(
                    article = art,
                    isBookmarked = uiState.bookmarks.any { it.id == art.id },
                    profile = uiState.profile,
                    readerFontScale = uiState.readerFontScale,
                    viewModel = viewModel,
                    onToggleBookmark = { viewModel.toggleBookmark(art) },
                    onOpenAuthToComment = { pushRoute(AppRoute.AuthAccount) },
                    onOpenRelatedArticle = { related -> pushRoute(AppRoute.ArticleDetail(related)) },
                    onBack = { popRoute() },
                )
            }

            AppRoute.AuthAccount -> {
                AuthAccountScreen(
                    uiState = uiState,
                    viewModel = viewModel,
                    onAuthCompleted = {
                        popRoute()
                    },
                    onBack = { popRoute() },
                )
            }

            AppRoute.CmsStudio -> {
                CmsStudioScreen(
                    uiState = uiState,
                    viewModel = viewModel,
                    onOpenAuth = { pushRoute(AppRoute.AuthAccount) },
                    onBack = { popRoute() },
                )
            }

            AppRoute.Notifications -> {
                NotificationsAlertsScreen(
                    prefs = uiState.notifPrefs,
                    recentArticles = uiState.articles,
                    onUpdatePrefs = { viewModel.updateNotifPrefs(it) },
                    onOpenArticle = { pushRoute(AppRoute.ArticleDetail(it)) },
                    onBack = { popRoute() },
                )
            }

            AppRoute.AppSettings -> {
                AppSettingsScreen(
                    themeMode = uiState.themeMode,
                    readerFontScale = uiState.readerFontScale,
                    autoRefreshEnabled = uiState.autoRefreshEnabled,
                    cachedCount = uiState.cachedArticles.size,
                    onThemeChange = { viewModel.setThemeMode(it) },
                    onFontScaleChange = { viewModel.setReaderFontScale(it) },
                    onAutoRefreshChange = { viewModel.setAutoRefreshEnabled(it) },
                    onClearCache = { viewModel.clearOfflineCache() },
                    onBack = { popRoute() },
                )
            }

            is AppRoute.ResultsPortal -> {
                ResultsLookupScreen(
                    initialBoard = currentRoute.initialBoard,
                    onBack = { popRoute() },
                )
            }

            AppRoute.JobsList -> {
                JobsVacanciesScreen(
                    articles = uiState.articles,
                    bookmarks = uiState.bookmarks,
                    onToggleBookmark = { viewModel.toggleBookmark(it) },
                    onOpenArticle = { pushRoute(AppRoute.ArticleDetail(it)) },
                    onBack = { popRoute() },
                )
            }

            AppRoute.Tabs -> {
                val navBarColor = if (uiState.themeMode == "light") MaterialTheme.colorScheme.surface else BrandDarkNavBar
                Scaffold(
                    containerColor = MaterialTheme.colorScheme.background,
                    bottomBar = {
                        NavigationBar(
                            containerColor = navBarColor,
                            tonalElevation = 0.dp,
                        ) {
                            val items = listOf(
                                "Home" to Icons.Default.Home,
                                "Categories" to Icons.Default.GridView,
                                "Search" to Icons.Default.Search,
                                "Bookmarks" to Icons.Default.Bookmarks,
                                "Profile" to Icons.Default.Person,
                            )
                            items.forEachIndexed { idx, (label, icon) ->
                                NavigationBarItem(
                                    selected = selectedTab == idx,
                                    onClick = { selectedTab = idx },
                                    icon = { Icon(icon, contentDescription = label) },
                                    label = { Text(label, maxLines = 1) },
                                    colors = NavigationBarItemDefaults.colors(
                                        selectedIconColor = BrandGold,
                                        selectedTextColor = BrandGold,
                                        indicatorColor = BrandBurntOrange,
                                        unselectedIconColor = MaterialTheme.colorScheme.onSurfaceVariant,
                                        unselectedTextColor = MaterialTheme.colorScheme.onSurfaceVariant,
                                    ),
                                )
                            }
                        }
                    },
                ) { padding ->
                    Box(modifier = Modifier.padding(padding)) {
                        when (selectedTab) {
                            0 -> HomeFeedScreen(
                                articles = uiState.articles,
                                categories = uiState.categories,
                                selectedCategoryId = uiState.selectedCategoryId,
                                isLoading = uiState.isLoadingFeed,
                                isOffline = uiState.isOffline,
                                bookmarks = uiState.bookmarks,
                                onSelectCategory = { viewModel.selectCategory(it) },
                                onRefresh = { viewModel.refreshFeed() },
                                onToggleBookmark = { viewModel.toggleBookmark(it) },
                                onOpenArticle = { pushRoute(AppRoute.ArticleDetail(it)) },
                                onOpenNotifications = { pushRoute(AppRoute.Notifications) },
                                onOpenResults = { board -> pushRoute(AppRoute.ResultsPortal(board)) },
                                onOpenJobs = { pushRoute(AppRoute.JobsList) },
                            )

                            1 -> CategoriesPortalsScreen(
                                categories = uiState.categories,
                                onSelectCategory = { catId ->
                                    viewModel.selectCategory(catId)
                                    selectedTab = 0
                                },
                            )

                            2 -> SearchScreen(
                                searchQuery = uiState.searchQuery,
                                articles = uiState.articles,
                                bookmarks = uiState.bookmarks,
                                isLoading = uiState.isLoadingFeed,
                                onSearchChange = { viewModel.updateSearch(it) },
                                onToggleBookmark = { viewModel.toggleBookmark(it) },
                                onOpenArticle = { pushRoute(AppRoute.ArticleDetail(it)) },
                            )

                            3 -> SavedOfflineScreen(
                                bookmarks = uiState.bookmarks,
                                cachedArticles = uiState.cachedArticles,
                                syncBusy = uiState.syncBusy,
                                onSyncNow = { viewModel.syncBookmarksNow() },
                                onToggleBookmark = { viewModel.toggleBookmark(it) },
                                onOpenArticle = { pushRoute(AppRoute.ArticleDetail(it)) },
                            )

                            else -> ProfileTabScreen(
                                profile = uiState.profile,
                                onOpenAuth = { pushRoute(AppRoute.AuthAccount) },
                                onOpenCmsStudio = { pushRoute(AppRoute.CmsStudio) },
                                onOpenNotifications = { pushRoute(AppRoute.Notifications) },
                                onOpenSettings = { pushRoute(AppRoute.AppSettings) },
                            )
                        }
                    }
                }
            }
        }
    }
}
