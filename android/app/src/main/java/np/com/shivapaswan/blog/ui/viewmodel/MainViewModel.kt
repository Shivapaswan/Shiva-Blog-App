package np.com.shivapaswan.blog.ui.viewmodel

import android.app.Application
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.google.firebase.auth.GoogleAuthProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import np.com.shivapaswan.blog.ShivaBlogApplication
import np.com.shivapaswan.blog.cms.model.CmsUserProfile
import np.com.shivapaswan.blog.cms.model.DeviceSessionInfo
import np.com.shivapaswan.blog.cms.model.LoginHistoryEntry
import np.com.shivapaswan.blog.cms.model.TwoFactorChallengeException
import np.com.shivapaswan.blog.cms.model.TwoFactorSetupInfo
import np.com.shivapaswan.blog.cms.model.TwoFactorStatus
import np.com.shivapaswan.blog.cms.network.CmsRepository
import np.com.shivapaswan.blog.data.model.ArticleComment
import np.com.shivapaswan.blog.data.model.BlogArticle
import np.com.shivapaswan.blog.data.model.BlogCategory
import np.com.shivapaswan.blog.data.model.NotificationPreferences
import np.com.shivapaswan.blog.data.network.BlogRepository
import java.io.ByteArrayOutputStream

data class ReaderUiState(
    val articles: List<BlogArticle> = emptyList(),
    val cachedArticles: List<BlogArticle> = emptyList(),
    val categories: List<BlogCategory> = defaultCategories(),
    val selectedCategoryId: Int? = null,
    val searchQuery: String = "",
    val isLoadingFeed: Boolean = true,
    val isOffline: Boolean = false,
    val bookmarks: List<BlogArticle> = emptyList(),
    val syncBusy: Boolean = false,
    val themeMode: String = "dark",
    val readerFontScale: Float = 1.0f,
    val autoRefreshEnabled: Boolean = true,
    val notifPrefs: NotificationPreferences = NotificationPreferences(),
    val profile: CmsUserProfile? = null,
    val devices: List<DeviceSessionInfo> = emptyList(),
    val loginHistory: List<LoginHistoryEntry> = emptyList(),
    val twoFactorStatus: TwoFactorStatus = TwoFactorStatus(enabled = false),
    val twoFactorSetup: TwoFactorSetupInfo? = null,
    val twoFactorChallenge: TwoFactorChallengeException? = null,
    val authBusy: Boolean = false,
    val authError: String? = null,
    val authInfo: String? = null,
)

private fun defaultCategories(): List<BlogCategory> = listOf(
    BlogCategory(8, "Lok Sewa", "lok-sewa"),
    BlogCategory(4, "Banking Jobs", "bank-jobs"),
    BlogCategory(12, "Nepal Government Jobs", "nepal-govt-jobs"),
    BlogCategory(505, "NEB", "neb"),
    BlogCategory(564, "SEE", "see"),
    BlogCategory(513, "Education News", "education-news"),
    BlogCategory(7, "Exam Notices", "exam-notices"),
    BlogCategory(331, "Career Guidance", "career-guidance"),
)

class MainViewModel(application: Application) : AndroidViewModel(application) {
    private val app = application as ShivaBlogApplication
    private val dao = app.database.dao()
    val secureStorage = app.secureStorage
    val firebase = app.firebaseProvider
    val blogRepo = BlogRepository(secureStorage)
    val cmsRepo = CmsRepository(secureStorage)

    private val _uiState = MutableStateFlow(
        ReaderUiState(
            themeMode = secureStorage.readThemeMode(),
            readerFontScale = secureStorage.readReaderFontScale(),
            autoRefreshEnabled = secureStorage.readAutoRefreshEnabled(),
            notifPrefs = secureStorage.readNotificationPreferences(),
        ),
    )
    val uiState: StateFlow<ReaderUiState> = _uiState.asStateFlow()

    init {
        observeBookmarks()
        loadInitialData()
        restoreSession()
    }

    private fun observeBookmarks() {
        viewModelScope.launch {
            dao.observeBookmarks().collect { rows ->
                _uiState.update { it.copy(bookmarks = rows.map(BlogArticle::fromBookmarkEntity)) }
            }
        }
    }

    private fun loadInitialData() {
        viewModelScope.launch {
            val cached = runCatching { dao.getCachedArticles().map(BlogArticle::fromCachedEntity) }
                .getOrDefault(emptyList())
            if (cached.isNotEmpty()) {
                _uiState.update { it.copy(cachedArticles = cached) }
            }
        }
        refreshFeed()
        viewModelScope.launch {
            runCatching { blogRepo.fetchCategories() }.onSuccess { cats ->
                if (cats.isNotEmpty()) {
                    _uiState.update { it.copy(categories = cats) }
                }
            }
        }
    }

    fun restoreSession() {
        viewModelScope.launch {
            val stored = secureStorage.readSession()
            if (stored.authHeader != null && !secureStorage.isSessionExpired()) {
                runCatching { cmsRepo.fetchCurrentProfile() }
                    .onSuccess { prof ->
                        _uiState.update { it.copy(profile = prof) }
                        refreshSecurityPanels()
                    }
            } else {
                val fbUser = firebase.auth.currentUser
                if (fbUser != null && !fbUser.isAnonymous) {
                    val token = runCatching { fbUser.getIdToken(false).await().token }.getOrNull()
                    if (!token.isNullOrBlank()) {
                        runCatching { cmsRepo.syncGoogleUser(token) }.onSuccess { prof ->
                            _uiState.update { it.copy(profile = prof) }
                            refreshSecurityPanels()
                        }
                    }
                }
            }
        }
    }

    fun selectCategory(categoryId: Int?) {
        _uiState.update { it.copy(selectedCategoryId = categoryId) }
        refreshFeed()
    }

    fun updateSearch(query: String) {
        _uiState.update { it.copy(searchQuery = query) }
        refreshFeed()
    }

    fun refreshFeed() {
        viewModelScope.launch {
            val catId = _uiState.value.selectedCategoryId
            val q = _uiState.value.searchQuery.takeIf { it.isNotBlank() }
            _uiState.update { it.copy(isLoadingFeed = true) }
            try {
                val posts = blogRepo.fetchPosts(page = 1, perPage = 30, categoryId = catId, search = q)
                dao.upsertCachedArticles(posts.map { it.toCachedEntity() })
                val allCached = dao.getCachedArticles().map(BlogArticle::fromCachedEntity)
                _uiState.update {
                    it.copy(
                        articles = posts,
                        cachedArticles = allCached,
                        isLoadingFeed = false,
                        isOffline = false,
                    )
                }
            } catch (_: Exception) {
                val cached = dao.getCachedArticles().map(BlogArticle::fromCachedEntity)
                _uiState.update {
                    it.copy(
                        articles = cached,
                        cachedArticles = cached,
                        isLoadingFeed = false,
                        isOffline = true,
                    )
                }
            }
        }
    }

    fun syncBookmarksNow() {
        viewModelScope.launch {
            _uiState.update { it.copy(syncBusy = true) }
            runCatching {
                val posts = blogRepo.fetchPosts(page = 1, perPage = 30)
                dao.upsertCachedArticles(posts.map { it.toCachedEntity() })
                val allCached = dao.getCachedArticles().map(BlogArticle::fromCachedEntity)
                _uiState.value.bookmarks.forEach { bm ->
                    runCatching { firebase.syncBookmark(bm, save = true) }
                }
                _uiState.update { it.copy(cachedArticles = allCached, isOffline = false) }
            }
            _uiState.update { it.copy(syncBusy = false) }
        }
    }

    fun clearOfflineCache() {
        viewModelScope.launch {
            dao.clearCachedArticles()
            _uiState.update { it.copy(cachedArticles = emptyList()) }
        }
    }

    fun toggleBookmark(article: BlogArticle) {
        viewModelScope.launch {
            val exists = _uiState.value.bookmarks.any { it.id == article.id }
            if (exists) {
                dao.deleteBookmark(article.id)
            } else {
                dao.upsertBookmark(article.toBookmarkEntity())
            }
            runCatching { firebase.syncBookmark(article, save = !exists) }
        }
    }

    fun recordArticleView(article: BlogArticle) {
        secureStorage.recordCategoryInterest(article.categories.map { it.id }, weight = 1)
    }

    fun setThemeMode(mode: String) {
        secureStorage.saveThemeMode(mode)
        _uiState.update { it.copy(themeMode = mode) }
        viewModelScope.launch {
            runCatching { firebase.updateThemePreference(mode) }
        }
    }

    fun setReaderFontScale(scale: Float) {
        val clamped = scale.coerceIn(0.85f, 1.35f)
        secureStorage.saveReaderFontScale(clamped)
        _uiState.update { it.copy(readerFontScale = clamped) }
    }

    fun setAutoRefreshEnabled(enabled: Boolean) {
        secureStorage.saveAutoRefreshEnabled(enabled)
        _uiState.update { it.copy(autoRefreshEnabled = enabled) }
    }

    fun updateNotifPrefs(prefs: NotificationPreferences) {
        secureStorage.saveNotificationPreferences(prefs)
        _uiState.update { it.copy(notifPrefs = prefs) }
    }

    fun clearAuthMessages() {
        _uiState.update { it.copy(authError = null, authInfo = null) }
    }

    fun cancelTwoFactorChallenge() {
        _uiState.update {
            it.copy(twoFactorChallenge = null, authError = null, authInfo = null)
        }
    }

    fun loginWithEmail(email: String, password: String, onSuccess: () -> Unit = {}) {
        viewModelScope.launch {
            _uiState.update { it.copy(authBusy = true, authError = null, authInfo = null) }
            try {
                val prof = cmsRepo.loginWithEmailPassword(email, password)
                _uiState.update {
                    it.copy(
                        profile = prof,
                        twoFactorChallenge = null,
                        authBusy = false,
                        authInfo = "Signed in as ${prof.displayName}.",
                    )
                }
                refreshSecurityPanels()
                onSuccess()
            } catch (challenge: TwoFactorChallengeException) {
                _uiState.update {
                    it.copy(
                        twoFactorChallenge = challenge,
                        authBusy = false,
                        authInfo = challenge.message,
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(authBusy = false, authError = e.message ?: "Login failed.")
                }
            }
        }
    }

    fun verifyTwoFactorLogin(code: String, onSuccess: () -> Unit = {}) {
        val challenge = _uiState.value.twoFactorChallenge ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(authBusy = true, authError = null, authInfo = null) }
            try {
                val prof = cmsRepo.verifyTwoFactorLogin(challenge.challengeToken, code)
                _uiState.update {
                    it.copy(
                        profile = prof,
                        twoFactorChallenge = null,
                        authBusy = false,
                        authInfo = "Signed in securely.",
                    )
                }
                refreshSecurityPanels()
                onSuccess()
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(authBusy = false, authError = e.message ?: "Invalid 6-digit code.")
                }
            }
        }
    }

    fun resendLoginTwoFactorCode() {
        val challenge = _uiState.value.twoFactorChallenge ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(authBusy = true, authError = null, authInfo = null) }
            try {
                val (msg, _) = cmsRepo.sendTwoFactorCode(challengeToken = challenge.challengeToken)
                _uiState.update { it.copy(authBusy = false, authInfo = msg) }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(authBusy = false, authError = e.message ?: "Unable to resend code.")
                }
            }
        }
    }

    fun registerSubscriber(
        username: String,
        email: String,
        password: String,
        onSuccess: () -> Unit = {},
    ) {
        viewModelScope.launch {
            _uiState.update { it.copy(authBusy = true, authError = null, authInfo = null) }
            try {
                val prof = cmsRepo.registerSubscriber(username, email, password)
                _uiState.update {
                    it.copy(
                        profile = prof,
                        authBusy = false,
                        authInfo = "Account created with Subscriber role.",
                    )
                }
                refreshSecurityPanels()
                onSuccess()
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(authBusy = false, authError = e.message ?: "Registration failed.")
                }
            }
        }
    }

    fun forgotPassword(email: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(authBusy = true, authError = null, authInfo = null) }
            try {
                val msg = cmsRepo.forgotPassword(email)
                _uiState.update { it.copy(authBusy = false, authInfo = msg) }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(authBusy = false, authError = e.message ?: "Password reset failed.")
                }
            }
        }
    }

    fun completeGoogleSignIn(googleIdToken: String, onSuccess: () -> Unit = {}) {
        viewModelScope.launch {
            _uiState.update { it.copy(authBusy = true, authError = null, authInfo = null) }
            try {
                val cred = GoogleAuthProvider.getCredential(googleIdToken, null)
                val authRes = firebase.auth.signInWithCredential(cred).await()
                val fbToken = authRes.user?.getIdToken(false)?.await()?.token ?: googleIdToken
                // Google Sign-In skips 2FA automatically
                val prof = cmsRepo.syncGoogleUser(fbToken)
                runCatching {
                    firebase.ensureUserProfileDoc(
                        overrideDisplayName = prof.displayName,
                        overridePhotoUrl = prof.photoUrl,
                        themePreference = _uiState.value.themeMode,
                    )
                }
                _uiState.update {
                    it.copy(
                        profile = prof,
                        twoFactorChallenge = null,
                        authBusy = false,
                        authInfo = "Signed in with Google.",
                    )
                }
                refreshSecurityPanels()
                onSuccess()
            } catch (e: Exception) {
                secureStorage.clearSession()
                _uiState.update {
                    it.copy(authBusy = false, authError = e.message ?: "Google Sign-In failed.")
                }
            }
        }
    }

    fun refreshSecurityPanels() {
        viewModelScope.launch {
            val freshProfile = runCatching { cmsRepo.fetchCurrentProfile() }.getOrNull()
            if (freshProfile != null) {
                _uiState.update { it.copy(profile = freshProfile) }
            }
            val sessions = runCatching { cmsRepo.fetchDeviceSessions() }.getOrDefault(emptyList())
            val history = runCatching { cmsRepo.fetchLoginHistory() }.getOrDefault(emptyList())
            val status = runCatching { cmsRepo.getTwoFactorStatus() }
                .getOrDefault(
                    TwoFactorStatus(
                        enabled = freshProfile?.twoFactorEnabled ?: _uiState.value.twoFactorStatus.enabled,
                        method = freshProfile?.twoFactorMethod ?: _uiState.value.twoFactorStatus.method,
                    ),
                )
            _uiState.update {
                it.copy(
                    devices = sessions,
                    loginHistory = history,
                    twoFactorStatus = status,
                )
            }
        }
    }

    fun updateProfile(displayName: String, firstName: String, lastName: String, bio: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(authBusy = true, authError = null, authInfo = null) }
            try {
                val updated = cmsRepo.updateProfile(displayName, firstName, lastName, bio)
                runCatching {
                    firebase.ensureUserProfileDoc(
                        overrideDisplayName = updated.displayName,
                        overridePhotoUrl = updated.photoUrl,
                        themePreference = _uiState.value.themeMode,
                    )
                }
                _uiState.update {
                    it.copy(
                        profile = updated,
                        authBusy = false,
                        authInfo = "Profile updated and synced.",
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(authBusy = false, authError = e.message ?: "Profile update failed.")
                }
            }
        }
    }

    fun uploadAvatarFromUri(context: Context, uri: Uri) {
        viewModelScope.launch {
            _uiState.update { it.copy(authBusy = true, authError = null, authInfo = null) }
            try {
                val bytes = compressUriToJpeg(context, uri, maxDim = 900, quality = 85)
                val updated = cmsRepo.uploadProfileAvatar(bytes)
                runCatching {
                    firebase.ensureUserProfileDoc(
                        overrideDisplayName = updated.displayName,
                        overridePhotoUrl = updated.photoUrl,
                        themePreference = _uiState.value.themeMode,
                    )
                }
                _uiState.update {
                    it.copy(
                        profile = updated,
                        authBusy = false,
                        authInfo = "Profile photo updated and synced.",
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(authBusy = false, authError = e.message ?: "Avatar upload failed.")
                }
            }
        }
    }

    fun changePassword(currentPw: String, newPw: String, revokeOthers: Boolean) {
        viewModelScope.launch {
            _uiState.update { it.copy(authBusy = true, authError = null, authInfo = null) }
            try {
                val msg = cmsRepo.changePassword(currentPw, newPw, revokeOthers)
                _uiState.update { it.copy(authBusy = false, authInfo = msg) }
                refreshSecurityPanels()
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(authBusy = false, authError = e.message ?: "Password update failed.")
                }
            }
        }
    }

    fun startTwoFactorSetup(method: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(authBusy = true, authError = null, authInfo = null) }
            try {
                val setup = cmsRepo.setupTwoFactor(method)
                _uiState.update {
                    it.copy(
                        twoFactorSetup = setup,
                        authBusy = false,
                        authInfo = setup.message.takeIf { m -> m.isNotBlank() },
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(authBusy = false, authError = e.message ?: "Unable to start 2FA setup.")
                }
            }
        }
    }

    fun sendTwoFactorActionCode(purpose: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(authBusy = true, authError = null, authInfo = null) }
            try {
                val (msg, _) = cmsRepo.sendTwoFactorCode(purpose = purpose)
                _uiState.update { it.copy(authBusy = false, authInfo = msg) }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(authBusy = false, authError = e.message ?: "Unable to send email code.")
                }
            }
        }
    }

    fun cancelTwoFactorSetup() {
        _uiState.update { it.copy(twoFactorSetup = null) }
    }

    fun confirmEnableTwoFactor(code: String) {
        val method = _uiState.value.twoFactorSetup?.method ?: "totp"
        viewModelScope.launch {
            _uiState.update { it.copy(authBusy = true, authError = null, authInfo = null) }
            try {
                val msg = cmsRepo.enableTwoFactor(code, method)
                _uiState.update {
                    it.copy(
                        twoFactorSetup = null,
                        twoFactorStatus = it.twoFactorStatus.copy(enabled = true, method = method),
                        authBusy = false,
                        authInfo = msg,
                    )
                }
                refreshSecurityPanels()
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(authBusy = false, authError = e.message ?: "Invalid verification code.")
                }
            }
        }
    }

    fun disableTwoFactor(input: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(authBusy = true, authError = null, authInfo = null) }
            try {
                val isCode = Regex("^\\d{6}$").matches(input.trim())
                val msg = cmsRepo.disableTwoFactor(
                    password = if (isCode) null else input,
                    code = if (isCode) input.trim() else null,
                )
                _uiState.update {
                    it.copy(
                        twoFactorStatus = it.twoFactorStatus.copy(enabled = false),
                        authBusy = false,
                        authInfo = msg,
                    )
                }
                refreshSecurityPanels()
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(authBusy = false, authError = e.message ?: "Unable to disable 2FA.")
                }
            }
        }
    }

    fun revokeSession(sid: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(authBusy = true, authError = null) }
            try {
                val updated = cmsRepo.revokeDeviceSession(sid = sid)
                _uiState.update { it.copy(devices = updated, authBusy = false, authInfo = "Device signed out.") }
            } catch (e: Exception) {
                _uiState.update { it.copy(authBusy = false, authError = e.message) }
            }
        }
    }

    fun revokeOtherSessions() {
        viewModelScope.launch {
            _uiState.update { it.copy(authBusy = true, authError = null) }
            try {
                val updated = cmsRepo.revokeDeviceSession(allOthers = true)
                _uiState.update {
                    it.copy(devices = updated, authBusy = false, authInfo = "Signed out all other devices.")
                }
            } catch (e: Exception) {
                _uiState.update { it.copy(authBusy = false, authError = e.message) }
            }
        }
    }

    fun signOut(allDevices: Boolean = false) {
        viewModelScope.launch {
            _uiState.update { it.copy(authBusy = true) }
            cmsRepo.signOut(all = allDevices)
            runCatching { firebase.auth.signOut() }
            _uiState.update {
                it.copy(
                    profile = null,
                    devices = emptyList(),
                    loginHistory = emptyList(),
                    twoFactorStatus = TwoFactorStatus(enabled = false),
                    twoFactorSetup = null,
                    twoFactorChallenge = null,
                    authBusy = false,
                    authInfo = if (allDevices) "Signed out of all devices." else "Signed out.",
                )
            }
        }
    }

    suspend fun loadComments(postId: Int): List<ArticleComment> =
        runCatching { blogRepo.fetchComments(postId) }.getOrDefault(emptyList())

    suspend fun submitComment(postId: Int, content: String, parentId: Int = 0): Result<ArticleComment> =
        runCatching { blogRepo.postComment(postId, content, parentId) }

    suspend fun loadRelatedArticles(target: BlogArticle, page: Int = 1): List<BlogArticle> =
        runCatching { blogRepo.fetchRelatedArticles(target, page = page, perPage = 10) }
            .getOrDefault(emptyList())

    suspend fun compressUriToJpeg(
        context: Context,
        uri: Uri,
        maxDim: Int = 1400,
        quality: Int = 84,
    ): ByteArray = withContext(Dispatchers.IO) {
        val rawBytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
            ?: throw Exception("Unable to read selected image.")
        val decoded = BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.size)
            ?: throw Exception("Unsupported image format.")
        val scale = minOf(1f, maxDim.toFloat() / maxOf(decoded.width, decoded.height).toFloat())
        val targetBitmap = if (scale < 1f) {
            Bitmap.createScaledBitmap(
                decoded,
                (decoded.width * scale).toInt().coerceAtLeast(1),
                (decoded.height * scale).toInt().coerceAtLeast(1),
                true,
            )
        } else {
            decoded
        }
        val out = ByteArrayOutputStream()
        targetBitmap.compress(Bitmap.CompressFormat.JPEG, quality, out)
        out.toByteArray()
    }
}
