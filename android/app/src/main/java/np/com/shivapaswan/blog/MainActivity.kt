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
import androidx.compose.material.icons.filled.Bookmark
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.School
import androidx.compose.material.icons.filled.Work
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import np.com.shivapaswan.blog.cms.ui.CmsStudioScreen
import np.com.shivapaswan.blog.data.model.BlogArticle
import np.com.shivapaswan.blog.ui.screens.ArticleDetailScreen
import np.com.shivapaswan.blog.ui.screens.AuthAccountScreen
import np.com.shivapaswan.blog.ui.screens.HomeFeedScreen
import np.com.shivapaswan.blog.ui.screens.JobsVacanciesScreen
import np.com.shivapaswan.blog.ui.screens.ProfileTabScreen
import np.com.shivapaswan.blog.ui.screens.ResultsLookupScreen
import np.com.shivapaswan.blog.ui.screens.SavedBookmarksScreen
import np.com.shivapaswan.blog.ui.theme.BrandGold
import np.com.shivapaswan.blog.ui.theme.ShivaBlogTheme
import np.com.shivapaswan.blog.ui.viewmodel.MainViewModel

private sealed interface AppRoute {
    data object Tabs : AppRoute
    data class ArticleDetail(val article: BlogArticle) : AppRoute
    data object AuthAccount : AppRoute
    data object CmsStudio : AppRoute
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

@OptIn(ExperimentalMaterial3Api::class)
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
                        // Return user directly to whichever page they came from (ArticleDetail, CMS, Profile, etc.)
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

            AppRoute.Tabs -> {
                val tabTitles = listOf(
                    "Shiva Blog",
                    "Jobs & Vacancies",
                    "SEE & NEB Results",
                    "Saved Articles",
                    "Account & Studio",
                )
                Scaffold(
                    topBar = {
                        TopAppBar(
                            title = { Text(tabTitles[selectedTab], fontWeight = FontWeight.Bold) },
                            actions = {
                                IconButton(onClick = { pushRoute(AppRoute.AuthAccount) }) {
                                    Icon(
                                        Icons.Default.Person,
                                        contentDescription = "Account",
                                        tint = if (uiState.profile != null) BrandGold else androidx.compose.material3.LocalContentColor.current,
                                    )
                                }
                            },
                        )
                    },
                    bottomBar = {
                        NavigationBar {
                            val items = listOf(
                                "Home" to Icons.Default.Home,
                                "Jobs" to Icons.Default.Work,
                                "Results" to Icons.Default.School,
                                "Saved" to Icons.Default.Bookmark,
                                "Profile" to Icons.Default.Person,
                            )
                            items.forEachIndexed { idx, (label, icon) ->
                                NavigationBarItem(
                                    selected = selectedTab == idx,
                                    onClick = { selectedTab = idx },
                                    icon = { Icon(icon, contentDescription = label) },
                                    label = { Text(label) },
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
                                searchQuery = uiState.searchQuery,
                                isLoading = uiState.isLoadingFeed,
                                isOffline = uiState.isOffline,
                                bookmarks = uiState.bookmarks,
                                onSelectCategory = { viewModel.selectCategory(it) },
                                onSearchChange = { viewModel.updateSearch(it) },
                                onRefresh = { viewModel.refreshFeed() },
                                onToggleBookmark = { viewModel.toggleBookmark(it) },
                                onOpenArticle = { pushRoute(AppRoute.ArticleDetail(it)) },
                            )

                            1 -> JobsVacanciesScreen(
                                articles = uiState.articles,
                                bookmarks = uiState.bookmarks,
                                onToggleBookmark = { viewModel.toggleBookmark(it) },
                                onOpenArticle = { pushRoute(AppRoute.ArticleDetail(it)) },
                            )

                            2 -> ResultsLookupScreen()

                            3 -> SavedBookmarksScreen(
                                bookmarks = uiState.bookmarks,
                                onRemoveBookmark = { viewModel.toggleBookmark(it) },
                                onOpenArticle = { pushRoute(AppRoute.ArticleDetail(it)) },
                            )

                            else -> ProfileTabScreen(
                                profile = uiState.profile,
                                themeMode = uiState.themeMode,
                                onThemeChange = { viewModel.setThemeMode(it) },
                                onOpenAuth = { pushRoute(AppRoute.AuthAccount) },
                                onOpenCmsStudio = { pushRoute(AppRoute.CmsStudio) },
                            )
                        }
                    }
                }
            }
        }
    }
}
