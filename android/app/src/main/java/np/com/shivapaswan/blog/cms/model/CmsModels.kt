package np.com.shivapaswan.blog.cms.model

import np.com.shivapaswan.blog.data.local.CmsDraftEntity
import org.json.JSONArray
import org.json.JSONObject

enum class CmsRole(val wire: String, val label: String) {
    ADMINISTRATOR("administrator", "Administrator"),
    CONTENT_WRITER_MANAGER("content_writer_manager", "Content Writer Manager"),
    EDITOR("editor", "Editor"),
    AUTHOR("author", "Author"),
    CONTENT_WRITER("content_writer", "Content Writer"),
    CONTRIBUTOR("contributor", "Contributor"),
    SUBSCRIBER("subscriber", "Subscriber");

    val isReviewer: Boolean
        get() = this == ADMINISTRATOR || this == CONTENT_WRITER_MANAGER || this == EDITOR

    val isCwmManager: Boolean
        get() = this == ADMINISTRATOR || this == CONTENT_WRITER_MANAGER

    val canAuthor: Boolean
        get() = this != SUBSCRIBER

    val canPublishDirectly: Boolean
        get() = this == ADMINISTRATOR || this == CONTENT_WRITER_MANAGER || this == EDITOR || this == AUTHOR

    val canUploadMedia: Boolean
        get() = this != SUBSCRIBER && this != CONTRIBUTOR

    val canApplyWriter: Boolean
        get() = this == SUBSCRIBER || this == CONTRIBUTOR

    companion object {
        fun parse(raw: String): CmsRole {
            val normalized = raw.trim().lowercase().replace(Regex("[\\s-]+"), "_")
            return when (normalized) {
                "administrator" -> ADMINISTRATOR
                "content_writer_manager", "contentwritermanager", "cwm_manager", "writer_manager", "content_manager", "cwm_admin" -> CONTENT_WRITER_MANAGER
                "editor" -> EDITOR
                "author" -> AUTHOR
                "content_writer", "contentwriter", "cwm_writer", "cwm_content_writer", "writer" -> CONTENT_WRITER
                "contributor" -> CONTRIBUTOR
                else -> SUBSCRIBER
            }
        }
    }
}

enum class CmsArticleStatus(val wire: String, val label: String) {
    DRAFT("draft", "Draft"),
    PENDING("pending", "Pending Review"),
    PUBLISHED("published", "Published"),
    REJECTED("rejected", "Rejected"),
    SCHEDULED("scheduled", "Scheduled"),
    PRIVATE("private", "Private");

    companion object {
        fun parse(raw: String): CmsArticleStatus = when (raw.trim().lowercase()) {
            "pending" -> PENDING
            "publish", "published" -> PUBLISHED
            "rejected" -> REJECTED
            "future", "scheduled" -> SCHEDULED
            "private" -> PRIVATE
            else -> DRAFT
        }
    }
}

data class CmsCapabilities(
    val canApplyWriter: Boolean = false,
    val canEditPosts: Boolean = false,
    val canUploadFiles: Boolean = false,
    val canPublishPosts: Boolean = false,
    val canEditOthersPosts: Boolean = false,
    val canPublishOthersPosts: Boolean = false,
    val canDeletePublishedPosts: Boolean = false,
    val canManageOptions: Boolean = false,
    val canManageWriters: Boolean = false,
) {
    companion object {
        fun fromRole(role: CmsRole): CmsCapabilities = CmsCapabilities(
            canApplyWriter = role.canApplyWriter,
            canEditPosts = role.canAuthor,
            canUploadFiles = role.canUploadMedia,
            canPublishPosts = role.canPublishDirectly,
            canEditOthersPosts = role.isReviewer,
            canPublishOthersPosts = role.isReviewer,
            canDeletePublishedPosts = role.isReviewer || role == CmsRole.AUTHOR,
            canManageOptions = role == CmsRole.ADMINISTRATOR,
            canManageWriters = role.isCwmManager,
        )

        fun fromJson(obj: JSONObject?, fallbackRole: CmsRole): CmsCapabilities {
            if (obj == null) return fromRole(fallbackRole)
            return CmsCapabilities(
                canApplyWriter = obj.optBoolean("canApplyWriter", false),
                canEditPosts = obj.optBoolean("canEditPosts", false),
                canUploadFiles = obj.optBoolean("canUploadFiles", false),
                canPublishPosts = obj.optBoolean("canPublishPosts", obj.optBoolean("canPublish", false)),
                canEditOthersPosts = obj.optBoolean("canEditOthersPosts", obj.optBoolean("canEditOthers", false)),
                canPublishOthersPosts = obj.optBoolean("canPublishOthersPosts", false),
                canDeletePublishedPosts = obj.optBoolean("canDeletePublishedPosts", false),
                canManageOptions = obj.optBoolean("canManageOptions", false),
                canManageWriters = obj.optBoolean("canManageWriters", false),
            )
        }
    }
}

fun isApprovedCmsUser(
    role: CmsRole,
    capabilities: CmsCapabilities? = null,
    cwmWriterStatus: String? = null,
    cwmUserStatus: String? = null,
): Boolean {
    if (cwmUserStatus == "suspended") return false
    val isWriterRole = role == CmsRole.ADMINISTRATOR ||
        role == CmsRole.CONTENT_WRITER_MANAGER ||
        role == CmsRole.EDITOR ||
        role == CmsRole.AUTHOR ||
        role == CmsRole.CONTENT_WRITER
    if (cwmWriterStatus == "approved") {
        return isWriterRole || role == CmsRole.CONTRIBUTOR || (capabilities?.canEditPosts == true)
    }
    if (isWriterRole) return true
    return (capabilities?.canEditPosts ?: role.canAuthor) && role != CmsRole.SUBSCRIBER
}

data class CmsUserProfile(
    val id: Int,
    val username: String,
    val displayName: String,
    val firstName: String = "",
    val lastName: String = "",
    val bio: String = "",
    val photoUrl: String = "",
    val email: String,
    val role: CmsRole,
    val wpRoleRaw: String,
    val wpRoleLabel: String,
    val capabilities: CmsCapabilities,
    val cwmWriterStatus: String,
    val cwmUserStatus: String,
    val cwmRejectionType: String? = null,
    val cwmRejectionDays: Int? = null,
    val cwmRejectionExpires: Int? = null,
    val cwmRejectionReason: String? = null,
    val cwmApprovalNote: String? = null,
    val currentSid: String? = null,
    val activeDevicesCount: Int = 0,
    val twoFactorEnabled: Boolean = false,
    val twoFactorMethod: String = "totp",
    val hasLocalPassword: Boolean = true,
) {
    val isSuspended: Boolean get() = cwmUserStatus == "suspended"

    val isApprovedForCms: Boolean
        get() = isApprovedCmsUser(role, capabilities, cwmWriterStatus, cwmUserStatus)

    companion object {
        fun fromJson(json: JSONObject): CmsUserProfile {
            val role = CmsRole.parse(json.optString("role", "subscriber"))
            val rawMethod = json.optString("twoFactorMethod", "totp").lowercase()
            return CmsUserProfile(
                id = json.optInt("id", 0),
                username = json.optString("username", ""),
                displayName = json.optString("displayName", json.optString("name", "Shiva Blog User")),
                firstName = json.optString("firstName", json.optString("first_name", "")),
                lastName = json.optString("lastName", json.optString("last_name", "")),
                bio = json.optString("bio", json.optString("description", "")),
                photoUrl = json.optString("photoURL", json.optString("avatarUrl", "")),
                email = json.optString("email", ""),
                role = role,
                wpRoleRaw = json.optString("wpRoleRaw", role.wire),
                wpRoleLabel = json.optString("wpRoleLabel", role.label),
                capabilities = CmsCapabilities.fromJson(json.optJSONObject("capabilities"), role),
                cwmWriterStatus = json.optString("cwmWriterStatus", "none"),
                cwmUserStatus = json.optString("cwmUserStatus", "active"),
                cwmRejectionType = json.optString("cwmRejectionType", "").takeIf { it.isNotBlank() && it != "null" },
                cwmRejectionDays = if (json.has("cwmRejectionDays") && !json.isNull("cwmRejectionDays")) json.optInt("cwmRejectionDays") else null,
                cwmRejectionExpires = if (json.has("cwmRejectionExpires") && !json.isNull("cwmRejectionExpires")) json.optInt("cwmRejectionExpires") else null,
                cwmRejectionReason = json.optString("cwmRejectionReason", "").takeIf { it.isNotBlank() && it != "null" },
                cwmApprovalNote = json.optString("cwmApprovalNote", "").takeIf { it.isNotBlank() && it != "null" },
                currentSid = json.optString("currentSid", "").takeIf { it.isNotBlank() && it != "null" },
                activeDevicesCount = json.optInt("activeDevicesCount", 0),
                twoFactorEnabled = json.optBoolean("twoFactorEnabled", false),
                twoFactorMethod = if (rawMethod == "email") "email" else "totp",
                hasLocalPassword = json.optBoolean("hasLocalPassword", true),
            )
        }
    }
}

data class DeviceSessionInfo(
    val sid: String,
    val deviceName: String,
    val platform: String,
    val source: String,
    val authMethod: String,
    val ipMasked: String,
    val createdAt: String,
    val lastActiveAt: String,
    val isCurrent: Boolean,
) {
    companion object {
        fun fromJson(json: JSONObject): DeviceSessionInfo {
            val platform = json.optString("platform", "unknown")
            val rawSource = json.optString("source", "").lowercase()
            val resolvedSource = when {
                rawSource == "web" || rawSource == "app" -> rawSource
                platform.equals("web", ignoreCase = true) -> "web"
                else -> "app"
            }
            return DeviceSessionInfo(
                sid = json.optString("sid", ""),
                deviceName = json.optString("deviceName", "Device"),
                platform = platform,
                source = resolvedSource,
                authMethod = json.optString("authMethod", "email_password"),
                ipMasked = json.optString("ipMasked", "Unknown"),
                createdAt = json.optString("createdAt", ""),
                lastActiveAt = json.optString("lastActiveAt", ""),
                isCurrent = json.optBoolean("isCurrent", false),
            )
        }
    }
}

data class LoginHistoryEntry(
    val time: Long,
    val timeLabel: String,
    val device: String,
    val platform: String,
    val source: String,
    val authMethod: String,
    val ipMasked: String,
    val newDevice: Boolean,
    val status: String,
) {
    companion object {
        fun fromJson(json: JSONObject): LoginHistoryEntry {
            val rawSource = json.optString("source", "app").lowercase()
            return LoginHistoryEntry(
                time = json.optLong("time", 0L),
                timeLabel = json.optString("timeLabel", ""),
                device = json.optString("device", "Device"),
                platform = json.optString("platform", ""),
                source = if (rawSource == "web") "web" else "app",
                authMethod = json.optString("authMethod", "email_password"),
                ipMasked = json.optString("ipMasked", "Unknown"),
                newDevice = json.optBoolean("newDevice", false),
                status = json.optString("status", "success"),
            )
        }
    }
}

data class TwoFactorStatus(
    val enabled: Boolean,
    val method: String = "totp",
    val pendingSetup: Boolean = false,
    val pendingMethod: String? = null,
    val emailMasked: String? = null,
    val googleBypass: Boolean = true,
) {
    companion object {
        fun fromJson(json: JSONObject): TwoFactorStatus {
            val method = if (json.optString("method", "totp").lowercase() == "email") "email" else "totp"
            val rawPending = json.optString("pendingMethod", "").lowercase()
            return TwoFactorStatus(
                enabled = json.optBoolean("enabled", false),
                method = method,
                pendingSetup = json.optBoolean("pendingSetup", json.optBoolean("hasPendingSetup", false)),
                pendingMethod = rawPending.takeIf { it == "email" || it == "totp" },
                emailMasked = json.optString("emailMasked", "").takeIf { it.isNotBlank() && it != "null" },
                googleBypass = json.optBoolean("googleBypass", json.optBoolean("googleSkipsTwoFactor", true)),
            )
        }
    }
}

data class TwoFactorSetupInfo(
    val method: String = "totp",
    val secret: String = "",
    val otpauthUrl: String = "",
    val issuer: String = "Shiva Blog",
    val account: String = "",
    val sent: Boolean = false,
    val emailMasked: String? = null,
    val message: String = "",
) {
    companion object {
        fun fromJson(json: JSONObject): TwoFactorSetupInfo {
            val method = if (json.optString("method", "totp").lowercase() == "email") "email" else "totp"
            return TwoFactorSetupInfo(
                method = method,
                secret = json.optString("secret", ""),
                otpauthUrl = json.optString("otpauthUrl", ""),
                issuer = json.optString("issuer", "Shiva Blog"),
                account = json.optString("account", json.optString("accountEmail", "")),
                sent = json.optBoolean("sent", false),
                emailMasked = json.optString("emailMasked", "").takeIf { it.isNotBlank() && it != "null" },
                message = json.optString("message", ""),
            )
        }
    }
}

class TwoFactorChallengeException(
    val challengeToken: String,
    val email: String,
    val method: String = "totp",
    val emailMasked: String? = null,
    override val message: String,
) : Exception(message)

data class WriterApplicationState(
    val role: CmsRole,
    val cwmWriterStatus: String,
    val cwmUserStatus: String,
    val canApply: Boolean,
    val rejectionType: String? = null,
    val rejectionDays: Int? = null,
    val rejectionExpires: Long? = null,
    val rejectionReason: String? = null,
    val approvalNote: String? = null,
    val application: Map<String, String> = emptyMap(),
) {
    companion object {
        fun fromJson(json: JSONObject): WriterApplicationState {
            val appObj = json.optJSONObject("application")
            val appMap = buildMap {
                appObj?.keys()?.forEach { k ->
                    put(k, appObj.optString(k, ""))
                }
            }
            return WriterApplicationState(
                role = CmsRole.parse(json.optString("role", "subscriber")),
                cwmWriterStatus = json.optString("cwmWriterStatus", "none"),
                cwmUserStatus = json.optString("cwmUserStatus", "active"),
                canApply = json.optBoolean("canApply", false),
                rejectionType = json.optString("rejectionType", "").takeIf { it.isNotBlank() && it != "null" },
                rejectionDays = if (json.has("rejectionDays") && !json.isNull("rejectionDays")) json.optInt("rejectionDays") else null,
                rejectionExpires = if (json.has("rejectionExpires") && !json.isNull("rejectionExpires")) json.optLong("rejectionExpires") else null,
                rejectionReason = json.optString("rejectionReason", "").takeIf { it.isNotBlank() && it != "null" },
                approvalNote = json.optString("approvalNote", "").takeIf { it.isNotBlank() && it != "null" },
                application = appMap,
            )
        }
    }
}

data class CwmActiveSession(
    val sid: String,
    val deviceName: String,
    val platform: String = "",
    val authMethod: String = "",
    val ipMasked: String = "",
    val source: String = "app",
    val lastActiveAt: String = "",
) {
    companion object {
        fun fromJson(json: JSONObject): CwmActiveSession = CwmActiveSession(
            sid = json.optString("sid", ""),
            deviceName = json.optString("deviceName", "Device Session"),
            platform = json.optString("platform", ""),
            authMethod = json.optString("authMethod", ""),
            ipMasked = json.optString("ipMasked", ""),
            source = json.optString("source", "app"),
            lastActiveAt = json.optString("lastActiveAt", ""),
        )
    }
}

data class CwmUserRecord(
    val id: Int,
    val username: String,
    val displayName: String,
    val email: String,
    val role: CmsRole,
    val wpRoleLabel: String,
    val cwmWriterStatus: String,
    val cwmUserStatus: String,
    val postCount: Int = 0,
    val isOnline: Boolean = false,
    val lastLoginAt: String? = null,
    val activeSessionsCount: Int = 0,
    val activeSessions: List<CwmActiveSession> = emptyList(),
    val fullName: String = "",
    val experience: String = "",
) {
    companion object {
        fun fromJson(json: JSONObject): CwmUserRecord {
            val role = CmsRole.parse(json.optString("role", "subscriber"))
            val rawSessions = json.optJSONArray("activeSessions")
            val sessions = buildList {
                if (rawSessions != null) {
                    for (i in 0 until rawSessions.length()) {
                        rawSessions.optJSONObject(i)?.let { add(CwmActiveSession.fromJson(it)) }
                    }
                }
            }
            val online = json.optBoolean("isOnline", false) ||
                json.optString("loginStatus", "").equals("online", ignoreCase = true)
            return CwmUserRecord(
                id = json.optInt("id", 0),
                username = json.optString("username", ""),
                displayName = json.optString("displayName", ""),
                email = json.optString("email", ""),
                role = role,
                wpRoleLabel = json.optString("wpRoleLabel", role.label),
                cwmWriterStatus = json.optString("cwmWriterStatus", "none"),
                cwmUserStatus = json.optString("cwmUserStatus", "active"),
                postCount = json.optInt("postCount", 0),
                isOnline = online,
                lastLoginAt = json.optString("lastLoginAt", "").takeIf { it.isNotBlank() && it != "null" },
                activeSessionsCount = json.optInt("activeSessionsCount", sessions.size),
                activeSessions = sessions,
                fullName = json.optString("fullName", ""),
                experience = json.optString("experience", ""),
            )
        }
    }
}

data class EditorialComment(
    val id: String,
    val authorName: String,
    val authorRole: String,
    val message: String,
    val createdAt: String,
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id)
        put("authorName", authorName)
        put("authorRole", authorRole)
        put("message", message)
        put("createdAt", createdAt)
    }

    companion object {
        fun fromJson(json: JSONObject): EditorialComment = EditorialComment(
            id = json.optString("id", ""),
            authorName = json.optString("authorName", "Reviewer"),
            authorRole = json.optString("authorRole", "editor"),
            message = json.optString("message", ""),
            createdAt = json.optString("createdAt", ""),
        )
    }
}

data class SubmissionHistoryEvent(
    val id: String,
    val type: String,
    val actorName: String,
    val actorRole: String,
    val note: String,
    val statusAfter: String,
    val createdAt: String,
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id)
        put("type", type)
        put("actorName", actorName)
        put("actorRole", actorRole)
        put("note", note)
        put("statusAfter", statusAfter)
        put("createdAt", createdAt)
    }

    companion object {
        fun fromJson(json: JSONObject): SubmissionHistoryEvent = SubmissionHistoryEvent(
            id = json.optString("id", ""),
            type = json.optString("type", "submitted"),
            actorName = json.optString("actorName", "Writer"),
            actorRole = json.optString("actorRole", "writer"),
            note = json.optString("note", ""),
            statusAfter = json.optString("statusAfter", "draft"),
            createdAt = json.optString("createdAt", ""),
        )
    }
}

class CmsConflictException(
    override val message: String,
    val serverArticle: CmsArticle? = null,
) : Exception(message)

data class CmsArticle(
    val localId: String,
    val wpPostId: Int? = null,
    val authorId: Int? = null,
    val authorName: String? = null,
    val title: String,
    val contentHtml: String,
    val excerpt: String = "",
    val status: CmsArticleStatus = CmsArticleStatus.DRAFT,
    val scheduledAt: String? = null,
    val featuredMediaId: Int? = null,
    val featuredImageUrl: String? = null,
    val categoryIds: List<Int> = emptyList(),
    val tagNames: List<String> = emptyList(),
    val seoTitle: String = "",
    val seoDescription: String = "",
    val focusKeyword: String = "",
    val canonicalUrl: String = "",
    val ogTitle: String = "",
    val ogDescription: String = "",
    val ogImageUrl: String = "",
    val rejectionReason: String? = null,
    val editorialComments: List<EditorialComment> = emptyList(),
    val submissionHistory: List<SubmissionHistoryEvent> = emptyList(),
    val revision: Int = 1,
    val baseRevision: Int = 0,
    val pendingSync: Boolean = false,
    val createdAt: String = "",
    val updatedAt: String = "",
) {
    fun toEntity(): CmsDraftEntity {
        val payload = JSONObject().apply {
            if (authorId != null) put("authorId", authorId)
            if (authorName != null) put("authorName", authorName)
            if (scheduledAt != null) put("scheduledAt", scheduledAt)
            if (featuredMediaId != null) put("featuredMediaId", featuredMediaId)
            if (featuredImageUrl != null) put("featuredImageUrl", featuredImageUrl)
            put("categoryIds", JSONArray(categoryIds))
            put("tagNames", JSONArray(tagNames))
            put("seoTitle", seoTitle)
            put("seoDescription", seoDescription)
            put("focusKeyword", focusKeyword)
            put("canonicalUrl", canonicalUrl)
            put("ogTitle", ogTitle)
            put("ogDescription", ogDescription)
            put("ogImageUrl", ogImageUrl)
            if (rejectionReason != null) put("rejectionReason", rejectionReason)
            put("editorialComments", JSONArray().apply { editorialComments.forEach { put(it.toJson()) } })
            put("submissionHistory", JSONArray().apply { submissionHistory.forEach { put(it.toJson()) } })
            put("createdAt", createdAt)
        }
        return CmsDraftEntity(
            localId = localId,
            wpPostId = wpPostId,
            title = title,
            contentHtml = contentHtml,
            excerpt = excerpt,
            status = status.wire,
            payloadJson = payload.toString(),
            revision = revision,
            baseRevision = baseRevision,
            pendingSync = pendingSync,
            updatedAt = updatedAt,
        )
    }

    companion object {
        fun fromEntity(entity: CmsDraftEntity): CmsArticle {
            val extra = try {
                JSONObject(entity.payloadJson)
            } catch (_: Exception) {
                JSONObject()
            }
            val cats = buildList {
                val arr = extra.optJSONArray("categoryIds")
                if (arr != null) for (i in 0 until arr.length()) add(arr.optInt(i))
            }.filter { it > 0 }
            val tags = buildList {
                val arr = extra.optJSONArray("tagNames")
                if (arr != null) for (i in 0 until arr.length()) {
                    val v = arr.optString(i, "").trim()
                    if (v.isNotEmpty()) add(v)
                }
            }
            val comments = buildList {
                val arr = extra.optJSONArray("editorialComments")
                if (arr != null) for (i in 0 until arr.length()) {
                    arr.optJSONObject(i)?.let { add(EditorialComment.fromJson(it)) }
                }
            }
            val history = buildList {
                val arr = extra.optJSONArray("submissionHistory")
                if (arr != null) for (i in 0 until arr.length()) {
                    arr.optJSONObject(i)?.let { add(SubmissionHistoryEvent.fromJson(it)) }
                }
            }
            return CmsArticle(
                localId = entity.localId,
                wpPostId = entity.wpPostId,
                authorId = if (extra.has("authorId")) extra.optInt("authorId") else null,
                authorName = extra.optString("authorName", "").takeIf { it.isNotBlank() },
                title = entity.title,
                contentHtml = entity.contentHtml,
                excerpt = entity.excerpt,
                status = CmsArticleStatus.parse(entity.status),
                scheduledAt = extra.optString("scheduledAt", "").takeIf { it.isNotBlank() },
                featuredMediaId = if (extra.has("featuredMediaId")) extra.optInt("featuredMediaId") else null,
                featuredImageUrl = extra.optString("featuredImageUrl", "").takeIf { it.isNotBlank() },
                categoryIds = cats,
                tagNames = tags,
                seoTitle = extra.optString("seoTitle", ""),
                seoDescription = extra.optString("seoDescription", ""),
                focusKeyword = extra.optString("focusKeyword", ""),
                canonicalUrl = extra.optString("canonicalUrl", ""),
                ogTitle = extra.optString("ogTitle", ""),
                ogDescription = extra.optString("ogDescription", ""),
                ogImageUrl = extra.optString("ogImageUrl", ""),
                rejectionReason = extra.optString("rejectionReason", "").takeIf { it.isNotBlank() },
                editorialComments = comments,
                submissionHistory = history,
                revision = entity.revision,
                baseRevision = entity.baseRevision,
                pendingSync = entity.pendingSync,
                createdAt = extra.optString("createdAt", entity.updatedAt),
                updatedAt = entity.updatedAt,
            )
        }

        fun fromServerJson(item: JSONObject): CmsArticle {
            val rev = item.optInt("revision", 1)
            val cats = buildList {
                val arr = item.optJSONArray("categoryIds")
                if (arr != null) for (i in 0 until arr.length()) {
                    val v = arr.optInt(i, 0)
                    if (v > 0) add(v)
                }
            }
            val tags = buildList {
                val arr = item.optJSONArray("tagNames")
                if (arr != null) for (i in 0 until arr.length()) {
                    val v = arr.optString(i, "").trim()
                    if (v.isNotEmpty()) add(v)
                }
            }
            val comments = buildList {
                val arr = item.optJSONArray("editorialComments")
                if (arr != null) for (i in 0 until arr.length()) {
                    arr.optJSONObject(i)?.let { add(EditorialComment.fromJson(it)) }
                }
            }
            val history = buildList {
                val arr = item.optJSONArray("submissionHistory")
                if (arr != null) for (i in 0 until arr.length()) {
                    arr.optJSONObject(i)?.let { add(SubmissionHistoryEvent.fromJson(it)) }
                }
            }
            val wpId = item.optInt("id", 0).takeIf { it > 0 }
            return CmsArticle(
                localId = "wp_${wpId ?: System.currentTimeMillis()}",
                wpPostId = wpId,
                authorId = item.optInt("authorId", 0).takeIf { it > 0 },
                authorName = item.optString("authorName", "").takeIf { it.isNotBlank() && it != "null" },
                title = item.optString("title", ""),
                contentHtml = item.optString("contentHtml", ""),
                excerpt = item.optString("excerpt", ""),
                status = CmsArticleStatus.parse(item.optString("status", "draft")),
                scheduledAt = item.optString("scheduledAt", "").takeIf { it.isNotBlank() && it != "null" },
                featuredMediaId = item.optInt("featuredMediaId", 0).takeIf { it > 0 },
                featuredImageUrl = item.optString("featuredImageUrl", "").takeIf { it.isNotBlank() && it != "null" },
                categoryIds = cats,
                tagNames = tags,
                seoTitle = item.optString("seoTitle", ""),
                seoDescription = item.optString("seoDescription", ""),
                focusKeyword = item.optString("focusKeyword", ""),
                canonicalUrl = item.optString("canonicalUrl", ""),
                ogTitle = item.optString("ogTitle", ""),
                ogDescription = item.optString("ogDescription", ""),
                ogImageUrl = item.optString("ogImageUrl", ""),
                rejectionReason = item.optString("rejectionReason", "").takeIf { it.isNotBlank() && it != "null" },
                editorialComments = comments,
                submissionHistory = history,
                revision = rev,
                baseRevision = rev,
                pendingSync = false,
                createdAt = item.optString("createdAt", item.optString("modified", "")),
                updatedAt = item.optString("modified", item.optString("updatedAt", "")),
            )
        }
    }
}

data class CmsMediaItem(
    val id: Int,
    val authorId: Int? = null,
    val authorName: String? = null,
    val url: String,
    val title: String,
    val altText: String = "",
    val caption: String = "",
    val createdAt: String = "",
) {
    companion object {
        fun fromJson(json: JSONObject): CmsMediaItem {
            val rawUrl = json.optString("url", json.optString("source_url", ""))
                .replaceFirst("http://", "https://")
                .trim()
            return CmsMediaItem(
                id = json.optInt("wpMediaId", json.optInt("id", 0)),
                authorId = json.optInt("authorId", json.optInt("author", 0)).takeIf { it > 0 },
                authorName = json.optString("authorName", "").takeIf { it.isNotBlank() && it != "null" },
                url = rawUrl,
                title = json.optString("title", "Media Asset").ifBlank { "Media Asset" },
                altText = json.optString("altText", json.optString("alt_text", "")),
                caption = json.optString("caption", ""),
                createdAt = json.optString("createdAt", json.optString("date_gmt", "")),
            )
        }
    }
}

data class CmsNotificationItem(
    val id: String,
    val type: String,
    val title: String,
    val message: String,
    val articleId: Int? = null,
    val articleTitle: String? = null,
    val actorName: String = "Shiva Blog CMS",
    val read: Boolean = false,
    val createdAt: String = "",
) {
    companion object {
        fun fromJson(json: JSONObject): CmsNotificationItem = CmsNotificationItem(
            id = json.optString("id", ""),
            type = json.optString("type", "submitted"),
            title = json.optString("title", "CMS Notification"),
            message = json.optString("message", ""),
            articleId = json.optInt("articleId", 0).takeIf { it > 0 },
            articleTitle = json.optString("articleTitle", "").takeIf { it.isNotBlank() && it != "null" },
            actorName = json.optString("actorName", "Editorial Team"),
            read = json.optBoolean("read", false),
            createdAt = json.optString("createdAt", ""),
        )
    }
}

data class PopularTag(
    val id: Int,
    val name: String,
    val count: Int,
)
