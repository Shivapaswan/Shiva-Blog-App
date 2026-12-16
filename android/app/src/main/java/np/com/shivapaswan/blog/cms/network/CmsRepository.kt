package np.com.shivapaswan.blog.cms.network

import android.os.Build
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import np.com.shivapaswan.blog.cms.model.CmsArticle
import np.com.shivapaswan.blog.cms.model.CmsArticleStatus
import np.com.shivapaswan.blog.cms.model.CmsConflictException
import np.com.shivapaswan.blog.cms.model.CmsMediaItem
import np.com.shivapaswan.blog.cms.model.CmsNotificationItem
import np.com.shivapaswan.blog.cms.model.CmsRole
import np.com.shivapaswan.blog.cms.model.CmsUserProfile
import np.com.shivapaswan.blog.cms.model.CwmUserRecord
import np.com.shivapaswan.blog.cms.model.DeviceSessionInfo
import np.com.shivapaswan.blog.cms.model.EditorialComment
import np.com.shivapaswan.blog.cms.model.LoginHistoryEntry
import np.com.shivapaswan.blog.cms.model.PopularTag
import np.com.shivapaswan.blog.cms.model.TwoFactorChallengeException
import np.com.shivapaswan.blog.cms.model.TwoFactorSetupInfo
import np.com.shivapaswan.blog.cms.model.TwoFactorStatus
import np.com.shivapaswan.blog.cms.model.WriterApplicationState
import np.com.shivapaswan.blog.data.network.HttpsClientFactory
import np.com.shivapaswan.blog.data.security.SecureStorageService
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject

class CmsRepository(private val secureStorage: SecureStorageService) {
    companion object {
        private const val SHIVA_CMS = "https://www.shivapaswan.com.np/wp-json/shiva-cms/v1"
        private const val WP_V2 = "https://www.shivapaswan.com.np/wp-json/wp/v2"
        private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()
        private const val MAX_IMAGE_BYTES = 5 * 1024 * 1024
    }

    private fun Request.Builder.withDeviceHeaders(authHeader: String? = null): Request.Builder {
        val model = "${Build.MANUFACTURER} ${Build.MODEL}".trim().ifEmpty { "Android Device" }
        header("Accept", "application/json")
        header("X-Device-Name", "Shiva Blog Android ($model)")
        header("X-Device-Platform", "android")
        if (!authHeader.isNullOrBlank()) {
            header("Authorization", authHeader)
        }
        return this
    }

    private fun extractError(rawBody: String, fallback: String): String {
        return try {
            val obj = JSONObject(rawBody)
            obj.optString("message", obj.optString("error", fallback))
                .takeIf { it.isNotBlank() && it != "null" } ?: fallback
        } catch (_: Exception) {
            fallback
        }
    }

    private fun storeSessionFromPayload(obj: JSONObject, authHeader: String): CmsUserProfile {
        val profile = CmsUserProfile.fromJson(obj)
        if (profile.isSuspended) {
            secureStorage.clearSession()
            throw Exception("This account is suspended under Content Writer Manager rules.")
        }
        secureStorage.saveSession(
            authorizationHeader = authHeader,
            role = profile.role.wire,
            displayName = profile.displayName,
            username = profile.username,
            email = profile.email,
            firstName = profile.firstName,
            lastName = profile.lastName,
            bio = profile.bio,
            photoUrl = profile.photoUrl,
            currentSid = profile.currentSid,
        )
        return profile
    }

    suspend fun loginWithEmailPassword(email: String, password: String): CmsUserProfile =
        withContext(Dispatchers.IO) {
            val cleanEmail = email.trim().lowercase()
            if (!cleanEmail.contains("@") || !cleanEmail.contains(".")) {
                throw Exception("Please enter a valid email address.")
            }
            val url = "$SHIVA_CMS/auth/login"
            HttpsClientFactory.requireHttps(url)
            val body = JSONObject().apply {
                put("email", cleanEmail)
                put("password", password)
            }
            val req = Request.Builder()
                .url(url)
                .withDeviceHeaders()
                .post(body.toString().toRequestBody(JSON_MEDIA))
                .build()

            HttpsClientFactory.client.newCall(req).execute().use { res ->
                val raw = res.body?.string().orEmpty()
                if (res.code == 429) {
                    throw Exception("Too many login attempts. Locked temporarily for protection.")
                }
                if (res.isSuccessful) {
                    val data = JSONObject(raw)
                    val challengeToken = data.optString("challengeToken", "").trim()
                    if (data.optBoolean("twoFactorRequired", false) && challengeToken.isNotEmpty()) {
                        val method = if (data.optString("method", "totp").lowercase() == "email") "email" else "totp"
                        val masked = data.optString("emailMasked", "").takeIf { it.isNotBlank() && it != "null" }
                        val defaultMsg = if (method == "email") {
                            "We sent a 6-digit verification code to ${masked ?: cleanEmail}."
                        } else {
                            "Enter the 6-digit verification code from your authenticator app."
                        }
                        throw TwoFactorChallengeException(
                            challengeToken = challengeToken,
                            email = data.optString("email", cleanEmail),
                            method = method,
                            emailMasked = masked,
                            message = data.optString("message", defaultMsg).ifBlank { defaultMsg },
                        )
                    }
                    val token = data.optString("token", "").trim()
                    if (token.isEmpty()) throw Exception("Server did not return a valid session token.")
                    return@withContext storeSessionFromPayload(data, "Bearer $token")
                }
                if (res.code == 403) {
                    secureStorage.clearSession()
                }
                throw Exception(extractError(raw, "Invalid email address or password."))
            }
        }

    suspend fun verifyTwoFactorLogin(challengeToken: String, code: String): CmsUserProfile =
        withContext(Dispatchers.IO) {
            val url = "$SHIVA_CMS/auth/2fa/verify-login"
            HttpsClientFactory.requireHttps(url)
            val body = JSONObject().apply {
                put("challengeToken", challengeToken.trim())
                put("code", code.trim())
            }
            val req = Request.Builder()
                .url(url)
                .withDeviceHeaders()
                .post(body.toString().toRequestBody(JSON_MEDIA))
                .build()
            HttpsClientFactory.client.newCall(req).execute().use { res ->
                val raw = res.body?.string().orEmpty()
                if (!res.isSuccessful) {
                    throw Exception(extractError(raw, "Invalid 6-digit verification code."))
                }
                val data = JSONObject(raw)
                val token = data.optString("token", "").trim()
                if (token.isEmpty()) throw Exception("Server did not return a valid session token.")
                storeSessionFromPayload(data, "Bearer $token")
            }
        }

    suspend fun sendTwoFactorCode(
        challengeToken: String? = null,
        purpose: String = "login",
    ): Pair<String, String?> = withContext(Dispatchers.IO) {
        val url = "$SHIVA_CMS/auth/2fa/send-code"
        HttpsClientFactory.requireHttps(url)
        val body = JSONObject()
        val authHeader: String?
        if (!challengeToken.isNullOrBlank()) {
            authHeader = null
            body.put("challengeToken", challengeToken.trim())
        } else {
            authHeader = secureStorage.readSession().authHeader ?: throw Exception("Sign in first.")
            body.put("purpose", purpose)
        }
        val req = Request.Builder()
            .url(url)
            .withDeviceHeaders(authHeader)
            .post(body.toString().toRequestBody(JSON_MEDIA))
            .build()
        HttpsClientFactory.client.newCall(req).execute().use { res ->
            val raw = res.body?.string().orEmpty()
            if (!res.isSuccessful) {
                throw Exception(extractError(raw, "Unable to send verification code."))
            }
            val obj = JSONObject(raw)
            val msg = obj.optString("message", "Verification code sent to your email.")
            val masked = obj.optString("emailMasked", "").takeIf { it.isNotBlank() && it != "null" }
            msg to masked
        }
    }

    suspend fun syncGoogleUser(idToken: String): CmsUserProfile = withContext(Dispatchers.IO) {
        val url = "$SHIVA_CMS/auth/google"
        HttpsClientFactory.requireHttps(url)
        val body = JSONObject().apply { put("idToken", idToken.trim()) }
        val req = Request.Builder()
            .url(url)
            .withDeviceHeaders()
            .post(body.toString().toRequestBody(JSON_MEDIA))
            .build()
        HttpsClientFactory.client.newCall(req).execute().use { res ->
            val raw = res.body?.string().orEmpty()
            if (res.code == 429) throw Exception("Too many authentication attempts. Try again later.")
            if (!res.isSuccessful) {
                if (res.code == 403) secureStorage.clearSession()
                throw Exception(extractError(raw, "Account sign-in failed (HTTP ${res.code})."))
            }
            val data = JSONObject(raw)
            val token = data.optString("token", "").trim()
            if (token.isEmpty()) throw Exception("Server did not return a session token.")
            storeSessionFromPayload(data, "Bearer $token")
        }
    }

    suspend fun registerSubscriber(
        username: String,
        email: String,
        password: String,
    ): CmsUserProfile = withContext(Dispatchers.IO) {
        val url = "$SHIVA_CMS/register"
        HttpsClientFactory.requireHttps(url)
        val body = JSONObject().apply {
            put("username", username.trim())
            put("email", email.trim().lowercase())
            put("password", password)
        }
        val req = Request.Builder()
            .url(url)
            .withDeviceHeaders()
            .post(body.toString().toRequestBody(JSON_MEDIA))
            .build()
        HttpsClientFactory.client.newCall(req).execute().use { res ->
            val raw = res.body?.string().orEmpty()
            if (!res.isSuccessful) {
                throw Exception(extractError(raw, "Registration rejected (HTTP ${res.code})."))
            }
            val data = JSONObject(raw)
            val token = data.optString("token", "").trim()
            if (token.isEmpty()) throw Exception("Registration succeeded without a session token.")
            storeSessionFromPayload(data, "Bearer $token")
        }
    }

    suspend fun forgotPassword(email: String): String = withContext(Dispatchers.IO) {
        val cleanEmail = email.trim().lowercase()
        if (!cleanEmail.contains("@") || !cleanEmail.contains(".")) {
            throw Exception("Please enter a valid email address.")
        }
        val url = "$SHIVA_CMS/auth/forgot-password"
        HttpsClientFactory.requireHttps(url)
        val body = JSONObject().apply { put("email", cleanEmail) }
        val req = Request.Builder()
            .url(url)
            .withDeviceHeaders()
            .post(body.toString().toRequestBody(JSON_MEDIA))
            .build()
        HttpsClientFactory.client.newCall(req).execute().use { res ->
            val raw = res.body?.string().orEmpty()
            if (!res.isSuccessful) {
                throw Exception(extractError(raw, "Password reset failed (HTTP ${res.code})."))
            }
            JSONObject(raw).optString(
                "message",
                "If a matching account exists for this email address, a password reset link has been sent.",
            )
        }
    }

    suspend fun fetchCurrentProfile(): CmsUserProfile = withContext(Dispatchers.IO) {
        val authHeader = secureStorage.readSession().authHeader ?: throw Exception("Not signed in.")
        val url = "$SHIVA_CMS/me"
        HttpsClientFactory.requireHttps(url)
        val req = Request.Builder().url(url).withDeviceHeaders(authHeader).get().build()
        HttpsClientFactory.client.newCall(req).execute().use { res ->
            val raw = res.body?.string().orEmpty()
            if (res.code == 401 || res.code == 403) {
                secureStorage.clearSession()
                throw Exception(extractError(raw, "Session expired or access revoked."))
            }
            if (!res.isSuccessful) {
                throw Exception(extractError(raw, "Unable to refresh profile (HTTP ${res.code})."))
            }
            storeSessionFromPayload(JSONObject(raw), authHeader)
        }
    }

    suspend fun updateProfile(
        displayName: String,
        firstName: String,
        lastName: String,
        bio: String,
    ): CmsUserProfile = withContext(Dispatchers.IO) {
        val authHeader = secureStorage.readSession().authHeader ?: throw Exception("Sign in first.")
        val cleanDisplay = displayName.trim()
        if (cleanDisplay.length < 2) throw Exception("Display name must be at least 2 characters.")
        val url = "$SHIVA_CMS/profile"
        HttpsClientFactory.requireHttps(url)
        val body = JSONObject().apply {
            put("displayName", cleanDisplay)
            put("firstName", firstName.trim())
            put("lastName", lastName.trim())
            put("bio", bio.trim())
        }
        val req = Request.Builder()
            .url(url)
            .withDeviceHeaders(authHeader)
            .post(body.toString().toRequestBody(JSON_MEDIA))
            .build()
        HttpsClientFactory.client.newCall(req).execute().use { res ->
            val raw = res.body?.string().orEmpty()
            if (!res.isSuccessful) {
                throw Exception(extractError(raw, "Unable to update profile (HTTP ${res.code})."))
            }
            storeSessionFromPayload(JSONObject(raw), authHeader)
        }
    }

    suspend fun uploadProfileAvatar(bytes: ByteArray, fileName: String = "avatar.jpg"): CmsUserProfile =
        withContext(Dispatchers.IO) {
            val authHeader = secureStorage.readSession().authHeader ?: throw Exception("Sign in first.")
            if (bytes.isEmpty() || bytes.size > MAX_IMAGE_BYTES) {
                throw Exception("Profile photo must be between 1 byte and 5 MB.")
            }
            val url = "$SHIVA_CMS/profile/avatar"
            HttpsClientFactory.requireHttps(url)
            val multipart = MultipartBody.Builder()
                .setType(MultipartBody.FORM)
                .addFormDataPart(
                    "file",
                    fileName,
                    bytes.toRequestBody("image/jpeg".toMediaType()),
                )
                .build()
            val req = Request.Builder()
                .url(url)
                .withDeviceHeaders(authHeader)
                .post(multipart)
                .build()
            HttpsClientFactory.client.newCall(req).execute().use { res ->
                val raw = res.body?.string().orEmpty()
                if (!res.isSuccessful) {
                    throw Exception(extractError(raw, "Profile photo upload failed (HTTP ${res.code})."))
                }
            }
            fetchCurrentProfile()
        }

    suspend fun changePassword(
        currentPassword: String,
        newPassword: String,
        revokeOtherDevices: Boolean,
    ): String = withContext(Dispatchers.IO) {
        val authHeader = secureStorage.readSession().authHeader ?: throw Exception("Sign in first.")
        val url = "$SHIVA_CMS/auth/change-password"
        HttpsClientFactory.requireHttps(url)
        val body = JSONObject().apply {
            put("currentPassword", currentPassword)
            put("newPassword", newPassword)
            put("revokeOtherDevices", revokeOtherDevices)
        }
        val req = Request.Builder()
            .url(url)
            .withDeviceHeaders(authHeader)
            .post(body.toString().toRequestBody(JSON_MEDIA))
            .build()
        HttpsClientFactory.client.newCall(req).execute().use { res ->
            val raw = res.body?.string().orEmpty()
            if (!res.isSuccessful) throw Exception(extractError(raw, "Password update failed."))
            JSONObject(raw).optString("message", "Password updated successfully.")
        }
    }

    suspend fun getTwoFactorStatus(): TwoFactorStatus = withContext(Dispatchers.IO) {
        val authHeader = secureStorage.readSession().authHeader ?: throw Exception("Sign in first.")
        val url = "$SHIVA_CMS/auth/2fa/status"
        HttpsClientFactory.requireHttps(url)
        val req = Request.Builder().url(url).withDeviceHeaders(authHeader).get().build()
        HttpsClientFactory.client.newCall(req).execute().use { res ->
            val raw = res.body?.string().orEmpty()
            if (!res.isSuccessful) throw Exception(extractError(raw, "Unable to check 2FA status."))
            TwoFactorStatus.fromJson(JSONObject(raw))
        }
    }

    suspend fun setupTwoFactor(method: String = "totp"): TwoFactorSetupInfo =
        withContext(Dispatchers.IO) {
            val authHeader = secureStorage.readSession().authHeader ?: throw Exception("Sign in first.")
            val cleanMethod = if (method == "email") "email" else "totp"
            val url = "$SHIVA_CMS/auth/2fa/setup"
            HttpsClientFactory.requireHttps(url)
            val body = JSONObject().apply { put("method", cleanMethod) }
            val req = Request.Builder()
                .url(url)
                .withDeviceHeaders(authHeader)
                .post(body.toString().toRequestBody(JSON_MEDIA))
                .build()
            HttpsClientFactory.client.newCall(req).execute().use { res ->
                val raw = res.body?.string().orEmpty()
                if (!res.isSuccessful) throw Exception(extractError(raw, "Unable to initialize 2FA setup."))
                TwoFactorSetupInfo.fromJson(JSONObject(raw))
            }
        }

    suspend fun enableTwoFactor(code: String, method: String? = null): String =
        withContext(Dispatchers.IO) {
            val authHeader = secureStorage.readSession().authHeader ?: throw Exception("Sign in first.")
            val url = "$SHIVA_CMS/auth/2fa/enable"
            HttpsClientFactory.requireHttps(url)
            val body = JSONObject().apply {
                put("code", code.trim())
                if (!method.isNullOrBlank()) put("method", method)
            }
            val req = Request.Builder()
                .url(url)
                .withDeviceHeaders(authHeader)
                .post(body.toString().toRequestBody(JSON_MEDIA))
                .build()
            HttpsClientFactory.client.newCall(req).execute().use { res ->
                val raw = res.body?.string().orEmpty()
                if (!res.isSuccessful) throw Exception(extractError(raw, "Invalid 6-digit verification code."))
                JSONObject(raw).optString("message", "Two-factor authentication is now ON.")
            }
        }

    suspend fun disableTwoFactor(password: String? = null, code: String? = null): String =
        withContext(Dispatchers.IO) {
            val authHeader = secureStorage.readSession().authHeader ?: throw Exception("Sign in first.")
            val url = "$SHIVA_CMS/auth/2fa/disable"
            HttpsClientFactory.requireHttps(url)
            val body = JSONObject().apply {
                if (!password.isNullOrEmpty()) {
                    put("password", password)
                    put("currentPassword", password)
                }
                if (!code.isNullOrBlank()) put("code", code.trim())
            }
            val req = Request.Builder()
                .url(url)
                .withDeviceHeaders(authHeader)
                .post(body.toString().toRequestBody(JSON_MEDIA))
                .build()
            HttpsClientFactory.client.newCall(req).execute().use { res ->
                val raw = res.body?.string().orEmpty()
                if (!res.isSuccessful) throw Exception(extractError(raw, "Unable to disable 2FA."))
                JSONObject(raw).optString("message", "Two-factor authentication turned OFF.")
            }
        }

    suspend fun fetchDeviceSessions(): List<DeviceSessionInfo> = withContext(Dispatchers.IO) {
        val authHeader = secureStorage.readSession().authHeader ?: throw Exception("Sign in first.")
        val url = "$SHIVA_CMS/auth/sessions"
        HttpsClientFactory.requireHttps(url)
        val req = Request.Builder().url(url).withDeviceHeaders(authHeader).get().build()
        HttpsClientFactory.client.newCall(req).execute().use { res ->
            val raw = res.body?.string().orEmpty()
            if (!res.isSuccessful) throw Exception(extractError(raw, "Unable to load logged-in devices."))
            val arr = JSONObject(raw).optJSONArray("sessions") ?: JSONArray()
            buildList {
                for (i in 0 until arr.length()) {
                    arr.optJSONObject(i)?.let { add(DeviceSessionInfo.fromJson(it)) }
                }
            }
        }
    }

    suspend fun revokeDeviceSession(
        sid: String? = null,
        allOthers: Boolean = false,
        all: Boolean = false,
    ): List<DeviceSessionInfo> = withContext(Dispatchers.IO) {
        val authHeader = secureStorage.readSession().authHeader ?: throw Exception("Sign in first.")
        val url = "$SHIVA_CMS/auth/sessions/revoke"
        HttpsClientFactory.requireHttps(url)
        val body = JSONObject().apply {
            if (!sid.isNullOrBlank()) put("sid", sid)
            if (allOthers) put("allOthers", true)
            if (all) put("all", true)
        }
        val req = Request.Builder()
            .url(url)
            .withDeviceHeaders(authHeader)
            .post(body.toString().toRequestBody(JSON_MEDIA))
            .build()
        HttpsClientFactory.client.newCall(req).execute().use { res ->
            val raw = res.body?.string().orEmpty()
            if (!res.isSuccessful) throw Exception(extractError(raw, "Unable to sign out device."))
            if (all) {
                secureStorage.clearSession()
                return@withContext emptyList()
            }
            val arr = JSONObject(raw).optJSONArray("sessions") ?: JSONArray()
            buildList {
                for (i in 0 until arr.length()) {
                    arr.optJSONObject(i)?.let { add(DeviceSessionInfo.fromJson(it)) }
                }
            }
        }
    }

    suspend fun fetchLoginHistory(): List<LoginHistoryEntry> = withContext(Dispatchers.IO) {
        val authHeader = secureStorage.readSession().authHeader ?: throw Exception("Sign in first.")
        val url = "$SHIVA_CMS/auth/login-history"
        HttpsClientFactory.requireHttps(url)
        val req = Request.Builder().url(url).withDeviceHeaders(authHeader).get().build()
        HttpsClientFactory.client.newCall(req).execute().use { res ->
            val raw = res.body?.string().orEmpty()
            if (!res.isSuccessful) throw Exception(extractError(raw, "Unable to load login history."))
            val arr = JSONObject(raw).optJSONArray("history") ?: JSONArray()
            buildList {
                for (i in 0 until arr.length()) {
                    arr.optJSONObject(i)?.let { add(LoginHistoryEntry.fromJson(it)) }
                }
            }
        }
    }

    suspend fun signOut(all: Boolean = false) = withContext(Dispatchers.IO) {
        val authHeader = secureStorage.readSession().authHeader
        if (!authHeader.isNullOrBlank() && authHeader.startsWith("Bearer scms1.")) {
            runCatching {
                val url = "$SHIVA_CMS/auth/logout"
                HttpsClientFactory.requireHttps(url)
                val req = Request.Builder()
                    .url(url)
                    .withDeviceHeaders(authHeader)
                    .post(JSONObject().apply { put("all", all) }.toString().toRequestBody(JSON_MEDIA))
                    .build()
                HttpsClientFactory.client.newCall(req).execute().close()
            }
        }
        secureStorage.clearSession()
    }

    suspend fun getWriterApplyState(): WriterApplicationState = withContext(Dispatchers.IO) {
        val authHeader = secureStorage.readSession().authHeader ?: throw Exception("Sign in first.")
        val url = "$SHIVA_CMS/writer-apply"
        HttpsClientFactory.requireHttps(url)
        val req = Request.Builder().url(url).withDeviceHeaders(authHeader).get().build()
        HttpsClientFactory.client.newCall(req).execute().use { res ->
            val raw = res.body?.string().orEmpty()
            if (!res.isSuccessful) throw Exception(extractError(raw, "Unable to load writer status."))
            WriterApplicationState.fromJson(JSONObject(raw))
        }
    }

    suspend fun submitWriterApplication(
        fullName: String,
        phone: String,
        location: String,
        articlesPerWeek: String,
        workingHours: String,
        employmentType: String,
        experience: String,
        samples: String,
    ): String = withContext(Dispatchers.IO) {
        val authHeader = secureStorage.readSession().authHeader ?: throw Exception("Sign in first.")
        val url = "$SHIVA_CMS/writer-apply"
        HttpsClientFactory.requireHttps(url)
        val body = JSONObject().apply {
            put("full_name", fullName.trim())
            put("phone", phone.trim())
            put("location", location.trim())
            put("articles_per_week", articlesPerWeek)
            put("working_hours", workingHours)
            put("employment_type", employmentType)
            put("experience", experience.trim())
            put("samples", samples.trim())
        }
        val req = Request.Builder()
            .url(url)
            .withDeviceHeaders(authHeader)
            .post(body.toString().toRequestBody(JSON_MEDIA))
            .build()
        HttpsClientFactory.client.newCall(req).execute().use { res ->
            val raw = res.body?.string().orEmpty()
            if (!res.isSuccessful) throw Exception(extractError(raw, "Writer application rejected."))
            JSONObject(raw).optString("message", "Writer application submitted and awaiting review.")
        }
    }

    suspend fun fetchManagedArticles(
        page: Int = 1,
        perPage: Int = 50,
        status: String? = null,
        categoryId: Int? = null,
        search: String? = null,
        orderBy: String = "modified",
        order: String = "DESC",
    ): Triple<List<CmsArticle>, Int, Int> = withContext(Dispatchers.IO) {
        val authHeader = secureStorage.readSession().authHeader ?: throw Exception("Sign in first.")
        val builder = "$SHIVA_CMS/articles".toHttpUrl().newBuilder()
            .addQueryParameter("page", page.toString())
            .addQueryParameter("per_page", perPage.coerceIn(1, 100).toString())
            .addQueryParameter("orderby", orderBy)
            .addQueryParameter("order", order)
        if (!status.isNullOrBlank() && status != "all") builder.addQueryParameter("status", status)
        if (categoryId != null && categoryId > 0) builder.addQueryParameter("categories", categoryId.toString())
        if (!search.isNullOrBlank()) builder.addQueryParameter("search", search.trim())
        val url = builder.build().toString()
        HttpsClientFactory.requireHttps(url)
        val req = Request.Builder().url(url).withDeviceHeaders(authHeader).get().build()
        HttpsClientFactory.client.newCall(req).execute().use { res ->
            val raw = res.body?.string().orEmpty()
            if (!res.isSuccessful) throw Exception(extractError(raw, "Unable to fetch CMS articles."))
            val decoded = JSONObject(raw)
            val arr = decoded.optJSONArray("articles") ?: JSONArray()
            val items = buildList {
                for (i in 0 until arr.length()) {
                    arr.optJSONObject(i)?.let { add(CmsArticle.fromServerJson(it)) }
                }
            }
            Triple(items, decoded.optInt("total", items.size), decoded.optInt("totalPages", 1))
        }
    }

    suspend fun saveOrSubmitArticle(
        article: CmsArticle,
        forceOverwrite: Boolean = false,
    ): CmsArticle = withContext(Dispatchers.IO) {
        val session = secureStorage.readSession()
        val authHeader = session.authHeader ?: throw Exception("Not authenticated.")
        val role = CmsRole.parse(session.role)
        if (!role.canAuthor) {
            throw Exception("Subscriber accounts cannot write articles until approved.")
        }
        val safeStatus = if (!role.canPublishDirectly && article.status != CmsArticleStatus.DRAFT) {
            CmsArticleStatus.PENDING
        } else {
            article.status
        }
        val url = if (article.wpPostId != null) {
            "$SHIVA_CMS/articles/${article.wpPostId}"
        } else {
            "$SHIVA_CMS/articles"
        }
        HttpsClientFactory.requireHttps(url)
        val body = JSONObject().apply {
            put("title", article.title)
            put("contentHtml", article.contentHtml)
            put("excerpt", article.excerpt)
            put("status", safeStatus.wire)
            put("categoryIds", JSONArray(article.categoryIds))
            put("tagNames", JSONArray(article.tagNames))
            if (article.featuredMediaId != null) put("featuredMediaId", article.featuredMediaId)
            put("seoTitle", article.seoTitle)
            put("seoDescription", article.seoDescription)
            put("focusKeyword", article.focusKeyword)
            put("canonicalUrl", article.canonicalUrl)
            put("ogTitle", article.ogTitle)
            put("ogDescription", article.ogDescription)
            put("ogImageUrl", article.ogImageUrl)
            if (!forceOverwrite && article.baseRevision > 0) {
                put("expectedRevision", article.baseRevision)
            }
        }
        val req = Request.Builder()
            .url(url)
            .withDeviceHeaders(authHeader)
            .post(body.toString().toRequestBody(JSON_MEDIA))
            .build()
        HttpsClientFactory.client.newCall(req).execute().use { res ->
            val raw = res.body?.string().orEmpty()
            if (res.code == 409) {
                val obj = runCatching { JSONObject(raw) }.getOrNull()
                val srv = obj?.optJSONObject("serverArticle")?.let { CmsArticle.fromServerJson(it) }
                throw CmsConflictException(
                    extractError(raw, "A newer revision exists on the server. Choose which version to keep."),
                    srv,
                )
            }
            if (!res.isSuccessful) {
                throw Exception(extractError(raw, "Article save failed (HTTP ${res.code})."))
            }
            val obj = JSONObject(raw)
            obj.optJSONObject("article")?.let { return@withContext CmsArticle.fromServerJson(it) }
            val nextId = obj.optInt("id", article.wpPostId ?: 0).takeIf { it > 0 }
            val nextRev = obj.optInt("revision", article.revision + 1)
            article.copy(
                wpPostId = nextId,
                status = safeStatus,
                revision = nextRev,
                baseRevision = nextRev,
                pendingSync = false,
                updatedAt = obj.optString("modified", article.updatedAt),
            )
        }
    }

    suspend fun reviewArticle(wpPostId: Int, decision: String, reason: String? = null) =
        withContext(Dispatchers.IO) {
            val authHeader = secureStorage.readSession().authHeader ?: throw Exception("Sign in first.")
            val url = "$SHIVA_CMS/articles/$wpPostId/review"
            HttpsClientFactory.requireHttps(url)
            val body = JSONObject().apply {
                put("decision", decision)
                put("reason", reason.orEmpty())
            }
            val req = Request.Builder()
                .url(url)
                .withDeviceHeaders(authHeader)
                .post(body.toString().toRequestBody(JSON_MEDIA))
                .build()
            HttpsClientFactory.client.newCall(req).execute().use { res ->
                val raw = res.body?.string().orEmpty()
                if (!res.isSuccessful) throw Exception(extractError(raw, "Review action rejected."))
            }
        }

    suspend fun postEditorialComment(wpPostId: Int, message: String): List<EditorialComment> =
        withContext(Dispatchers.IO) {
            val authHeader = secureStorage.readSession().authHeader ?: throw Exception("Sign in first.")
            val url = "$SHIVA_CMS/articles/$wpPostId/comments"
            HttpsClientFactory.requireHttps(url)
            val body = JSONObject().apply { put("message", message.trim()) }
            val req = Request.Builder()
                .url(url)
                .withDeviceHeaders(authHeader)
                .post(body.toString().toRequestBody(JSON_MEDIA))
                .build()
            HttpsClientFactory.client.newCall(req).execute().use { res ->
                val raw = res.body?.string().orEmpty()
                if (!res.isSuccessful) throw Exception(extractError(raw, "Unable to add editorial comment."))
                val arr = JSONObject(raw).optJSONArray("editorialComments") ?: JSONArray()
                buildList {
                    for (i in 0 until arr.length()) {
                        arr.optJSONObject(i)?.let { add(EditorialComment.fromJson(it)) }
                    }
                }
            }
        }

    suspend fun fetchManagedMedia(page: Int = 1, perPage: Int = 50): List<CmsMediaItem> =
        withContext(Dispatchers.IO) {
            val authHeader = secureStorage.readSession().authHeader ?: throw Exception("Sign in first.")
            val url = "$SHIVA_CMS/media?page=$page&per_page=$perPage"
            HttpsClientFactory.requireHttps(url)
            val req = Request.Builder().url(url).withDeviceHeaders(authHeader).get().build()
            HttpsClientFactory.client.newCall(req).execute().use { res ->
                if (!res.isSuccessful) return@withContext emptyList()
                val arr = JSONObject(res.body?.string().orEmpty()).optJSONArray("media") ?: JSONArray()
                buildList {
                    for (i in 0 until arr.length()) {
                        arr.optJSONObject(i)?.let {
                            val item = CmsMediaItem.fromJson(it)
                            if (item.url.isNotBlank()) add(item)
                        }
                    }
                }
            }
        }

    suspend fun uploadImageBytes(
        bytes: ByteArray,
        title: String,
        altText: String,
    ): CmsMediaItem = withContext(Dispatchers.IO) {
        val authHeader = secureStorage.readSession().authHeader ?: throw Exception("Sign in first.")
        if (bytes.isEmpty() || bytes.size > MAX_IMAGE_BYTES) {
            throw Exception("Image must be between 1 byte and 5 MB.")
        }
        val url = "$SHIVA_CMS/media"
        HttpsClientFactory.requireHttps(url)
        val multipart = MultipartBody.Builder()
            .setType(MultipartBody.FORM)
            .addFormDataPart("title", title)
            .addFormDataPart("altText", altText)
            .addFormDataPart("caption", "")
            .addFormDataPart(
                "file",
                "shiva_${System.currentTimeMillis()}.jpg",
                bytes.toRequestBody("image/jpeg".toMediaType()),
            )
            .build()
        val req = Request.Builder().url(url).withDeviceHeaders(authHeader).post(multipart).build()
        HttpsClientFactory.client.newCall(req).execute().use { res ->
            val raw = res.body?.string().orEmpty()
            if (!res.isSuccessful) throw Exception(extractError(raw, "Media upload failed."))
            CmsMediaItem.fromJson(JSONObject(raw))
        }
    }

    suspend fun fetchPopularTags(): List<PopularTag> = withContext(Dispatchers.IO) {
        val url = "$WP_V2/tags?orderby=count&order=desc&per_page=15"
        HttpsClientFactory.requireHttps(url)
        val req = Request.Builder().url(url).header("Accept", "application/json").get().build()
        HttpsClientFactory.client.newCall(req).execute().use { res ->
            if (!res.isSuccessful) return@withContext emptyList()
            val arr = JSONArray(res.body?.string().orEmpty())
            buildList {
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    val id = obj.optInt("id", 0)
                    val name = obj.optString("name", "").trim()
                    if (id > 0 && name.isNotEmpty()) {
                        add(PopularTag(id, name, obj.optInt("count", 0)))
                    }
                }
            }
        }
    }

    suspend fun fetchNotifications(): List<CmsNotificationItem> = withContext(Dispatchers.IO) {
        val authHeader = secureStorage.readSession().authHeader ?: return@withContext emptyList()
        val url = "$SHIVA_CMS/notifications"
        HttpsClientFactory.requireHttps(url)
        val req = Request.Builder().url(url).withDeviceHeaders(authHeader).get().build()
        HttpsClientFactory.client.newCall(req).execute().use { res ->
            if (!res.isSuccessful) return@withContext emptyList()
            val arr = JSONObject(res.body?.string().orEmpty()).optJSONArray("notifications") ?: JSONArray()
            buildList {
                for (i in 0 until arr.length()) {
                    arr.optJSONObject(i)?.let { add(CmsNotificationItem.fromJson(it)) }
                }
            }
        }
    }

    suspend fun markNotificationRead(notificationId: String) = withContext(Dispatchers.IO) {
        val authHeader = secureStorage.readSession().authHeader ?: return@withContext
        val url = "$SHIVA_CMS/notifications/$notificationId/read"
        HttpsClientFactory.requireHttps(url)
        val req = Request.Builder()
            .url(url)
            .withDeviceHeaders(authHeader)
            .post("{}".toRequestBody(JSON_MEDIA))
            .build()
        HttpsClientFactory.client.newCall(req).execute().close()
    }

    suspend fun fetchCwmUsers(): List<CwmUserRecord> = withContext(Dispatchers.IO) {
        val authHeader = secureStorage.readSession().authHeader ?: throw Exception("Sign in first.")
        val url = "$SHIVA_CMS/cwm/users"
        HttpsClientFactory.requireHttps(url)
        val req = Request.Builder().url(url).withDeviceHeaders(authHeader).get().build()
        HttpsClientFactory.client.newCall(req).execute().use { res ->
            val raw = res.body?.string().orEmpty()
            if (!res.isSuccessful) throw Exception(extractError(raw, "Unable to load users."))
            val arr = JSONObject(raw).optJSONArray("users") ?: JSONArray()
            buildList {
                for (i in 0 until arr.length()) {
                    arr.optJSONObject(i)?.let { add(CwmUserRecord.fromJson(it)) }
                }
            }
        }
    }

    suspend fun performCwmUserAction(
        userId: Int,
        action: String,
        targetRole: String? = null,
        reason: String? = null,
        sid: String? = null,
    ) = withContext(Dispatchers.IO) {
        val authHeader = secureStorage.readSession().authHeader ?: throw Exception("Sign in first.")
        val url = "$SHIVA_CMS/cwm/users/$userId/action"
        HttpsClientFactory.requireHttps(url)
        val body = JSONObject().apply {
            put("action", action)
            if (!targetRole.isNullOrBlank()) put("target_role", targetRole)
            if (!reason.isNullOrBlank()) put("reason", reason)
            if (!sid.isNullOrBlank()) put("sid", sid)
        }
        val req = Request.Builder()
            .url(url)
            .withDeviceHeaders(authHeader)
            .post(body.toString().toRequestBody(JSON_MEDIA))
            .build()
        HttpsClientFactory.client.newCall(req).execute().use { res ->
            val raw = res.body?.string().orEmpty()
            if (!res.isSuccessful) throw Exception(extractError(raw, "User action failed."))
        }
    }
}
