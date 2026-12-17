package np.com.shivapaswan.blog.data.model

import np.com.shivapaswan.blog.data.local.BookmarkEntity
import np.com.shivapaswan.blog.data.local.CachedArticleEntity
import org.json.JSONArray
import org.json.JSONObject

data class NotificationPreferences(
    val allPushEnabled: Boolean = true,
    val newArticles: Boolean = true,
    val lokSewaAlerts: Boolean = true,
    val bankingAlerts: Boolean = true,
    val seeNebResults: Boolean = true,
    val examRoutineNotices: Boolean = true,
    val editorialUpdates: Boolean = true,
) {
    fun toJsonString(): String = JSONObject().apply {
        put("allPushEnabled", allPushEnabled)
        put("newArticles", newArticles)
        put("lokSewaAlerts", lokSewaAlerts)
        put("bankingAlerts", bankingAlerts)
        put("seeNebResults", seeNebResults)
        put("examRoutineNotices", examRoutineNotices)
        put("editorialUpdates", editorialUpdates)
    }.toString()

    companion object {
        fun fromJsonString(raw: String?): NotificationPreferences {
            if (raw.isNullOrBlank()) return NotificationPreferences()
            return try {
                val obj = JSONObject(raw)
                NotificationPreferences(
                    allPushEnabled = obj.optBoolean("allPushEnabled", true),
                    newArticles = obj.optBoolean("newArticles", true),
                    lokSewaAlerts = obj.optBoolean("lokSewaAlerts", true),
                    bankingAlerts = obj.optBoolean("bankingAlerts", true),
                    seeNebResults = obj.optBoolean("seeNebResults", true),
                    examRoutineNotices = obj.optBoolean("examRoutineNotices", true),
                    editorialUpdates = obj.optBoolean("editorialUpdates", true),
                )
            } catch (_: Exception) {
                NotificationPreferences()
            }
        }
    }
}

data class BlogCategory(
    val id: Int,
    val name: String,
    val slug: String,
    val count: Int = 0,
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id)
        put("name", name)
        put("slug", slug)
        put("count", count)
    }

    companion object {
        fun fromJson(obj: JSONObject): BlogCategory = BlogCategory(
            id = obj.optInt("id", 0),
            name = obj.optString("name", "News").trim().ifEmpty { "News" },
            slug = obj.optString("slug", "news"),
            count = obj.optInt("count", 0),
        )

        fun listFromJsonString(raw: String): List<BlogCategory> = try {
            val arr = JSONArray(raw)
            buildList {
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    add(fromJson(obj))
                }
            }
        } catch (_: Exception) {
            emptyList()
        }

        fun listToJsonString(items: List<BlogCategory>): String {
            val arr = JSONArray()
            items.forEach { arr.put(it.toJson()) }
            return arr.toString()
        }
    }
}

data class VacancySpecifications(
    val organization: String?,
    val deadline: String?,
    val positions: String?,
    val qualification: String?,
)

data class BlogArticle(
    val id: Int,
    val title: String,
    val excerpt: String,
    val contentHtml: String,
    val publishedDate: String,
    val link: String,
    val authorName: String,
    val featuredImageUrl: String,
    val categories: List<BlogCategory>,
    val tags: List<String> = emptyList(),
) {
    val readingTimeMinutes: Int
        get() {
            val words = stripHtml(contentHtml).split(Regex("\\s+")).count { it.isNotBlank() }
            return (words / 180).coerceIn(1, 30)
        }

    fun formattedDate(): String {
        val datePart = publishedDate.substringBefore("T").trim()
        val parts = datePart.split("-")
        if (parts.size != 3) return datePart
        val year = parts[0]
        val monthIdx = parts[1].toIntOrNull()?.minus(1) ?: return datePart
        val day = parts[2].toIntOrNull() ?: return datePart
        val months = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
        val monthName = months.getOrNull(monthIdx) ?: return datePart
        return "$monthName $day, $year"
    }

    fun extractVacancySpecs(): VacancySpecifications? {
        val isVacancyCat = categories.any { it.id in setOf(8, 4, 12, 9, 3) }
        val plain = stripHtml(contentHtml)
        val hasKeywords = Regex(
            "(vacancy|advertisement|application\\s+deadline|last\\s+date|no\\.?\\s*of\\s*posts|darbandi|पद\\s*संख्या|अन्तिम\\s*मिति|आवेदन)",
            RegexOption.IGNORE_CASE,
        ).containsMatchIn("$title\n$plain")
        if (!isVacancyCat || !hasKeywords) return null

        fun matchGroup(pattern: String): String? {
            val m = Regex(pattern, RegexOption.IGNORE_CASE).find(plain) ?: return null
            return m.groupValues.getOrNull(1)?.trim()?.take(120)?.takeIf { it.isNotEmpty() }
        }

        val org = matchGroup("(?:organization|commission|bank|authority|संस्था)\\s*[:\\-]\\s*([^\\n.;]{3,80})")
        val deadline = matchGroup("(?:last\\s+date|deadline|closing\\s+date|अन्तिम\\s*मिति)\\s*[:\\-]\\s*([^\\n.;]{3,60})")
        val positions = matchGroup("(?:posts?|vacancies|seats?|पद\\s*संख्या)\\s*[:\\-]\\s*([^\\n.;]{1,60})")
        val qual = matchGroup("(?:qualification|eligibility|शैक्षिक\\s*योग्यता)\\s*[:\\-]\\s*([^\\n.;]{3,90})")

        if (org == null && deadline == null && positions == null && qual == null) return null
        return VacancySpecifications(org, deadline, positions, qual)
    }

    fun toCachedEntity(nowMs: Long = System.currentTimeMillis()): CachedArticleEntity = CachedArticleEntity(
        id = id,
        title = title,
        excerpt = excerpt,
        contentHtml = contentHtml,
        publishedDate = publishedDate,
        link = link,
        authorName = authorName,
        featuredImageUrl = featuredImageUrl,
        categoriesJson = BlogCategory.listToJsonString(categories),
        updatedAtEpochMs = nowMs,
    )

    fun toBookmarkEntity(nowMs: Long = System.currentTimeMillis()): BookmarkEntity = BookmarkEntity(
        id = id,
        title = title,
        excerpt = excerpt,
        contentHtml = contentHtml,
        publishedDate = publishedDate,
        link = link,
        authorName = authorName,
        featuredImageUrl = featuredImageUrl,
        categoriesJson = BlogCategory.listToJsonString(categories),
        savedAtEpochMs = nowMs,
    )

    companion object {
        fun fromCachedEntity(entity: CachedArticleEntity): BlogArticle = BlogArticle(
            id = entity.id,
            title = entity.title,
            excerpt = entity.excerpt,
            contentHtml = entity.contentHtml,
            publishedDate = entity.publishedDate,
            link = entity.link,
            authorName = entity.authorName,
            featuredImageUrl = entity.featuredImageUrl,
            categories = BlogCategory.listFromJsonString(entity.categoriesJson),
        )

        fun fromBookmarkEntity(entity: BookmarkEntity): BlogArticle = BlogArticle(
            id = entity.id,
            title = entity.title,
            excerpt = entity.excerpt,
            contentHtml = entity.contentHtml,
            publishedDate = entity.publishedDate,
            link = entity.link,
            authorName = entity.authorName,
            featuredImageUrl = entity.featuredImageUrl,
            categories = BlogCategory.listFromJsonString(entity.categoriesJson),
        )

        fun fromRestJson(json: JSONObject): BlogArticle {
            val rawLink = json.optString("link", "").replaceFirst("http://", "https://").trim()
            if (!rawLink.startsWith("https://")) {
                throw IllegalArgumentException("Rejected non-HTTPS article URL")
            }

            val embedded = json.optJSONObject("_embedded")
            val mediaArr = embedded?.optJSONArray("wp:featuredmedia")
            val rawImg = mediaArr?.optJSONObject(0)?.optString("source_url", "").orEmpty()
                .replaceFirst("http://", "https://")
                .trim()

            val authors = embedded?.optJSONArray("author")
            val author = authors?.optJSONObject(0)?.optString("name", "Shiva Paswan")
                ?.takeIf { it.isNotBlank() } ?: "Shiva Paswan"

            val termGroups = embedded?.optJSONArray("wp:term")
            val rawCats = termGroups?.optJSONArray(0)
            val cats = buildList {
                if (rawCats != null) {
                    for (i in 0 until rawCats.length()) {
                        val catObj = rawCats.optJSONObject(i) ?: continue
                        add(BlogCategory.fromJson(catObj))
                    }
                }
            }
            val rawTags = termGroups?.optJSONArray(1)
            val tags = buildList {
                if (rawTags != null) {
                    for (i in 0 until rawTags.length()) {
                        val name = rawTags.optJSONObject(i)?.optString("name", "").orEmpty().trim()
                        if (name.isNotEmpty()) add(name)
                    }
                }
            }

            val titleRendered = json.optJSONObject("title")?.optString("rendered", "Untitled Notice")
                ?: json.optString("title", "Untitled Notice")
            val excerptRendered = json.optJSONObject("excerpt")?.optString("rendered", "")
                ?: json.optString("excerpt", "")
            val contentRendered = json.optJSONObject("content")?.optString("rendered", "")
                ?: json.optString("content", "")

            return BlogArticle(
                id = json.optInt("id", 0),
                title = stripHtml(titleRendered),
                excerpt = stripHtml(excerptRendered),
                contentHtml = sanitizeHtml(contentRendered),
                publishedDate = json.optString("date", ""),
                link = rawLink,
                authorName = stripHtml(author),
                featuredImageUrl = if (rawImg.startsWith("https://")) rawImg else "",
                categories = cats,
                tags = tags,
            )
        }

        fun stripHtml(input: String): String {
            var clean = input
            var prev = ""
            val tagRegex = Regex("<[^>]*>")
            while (clean != prev) {
                prev = clean
                clean = clean.replace(tagRegex, " ")
            }
            return clean
                .replace("&amp;", "&")
                .replace("&#8211;", "–")
                .replace("&#8212;", "—")
                .replace("&#039;", "'")
                .replace("&quot;", "\"")
                .replace("&lt;", "<")
                .replace("&gt;", ">")
                .replace("&nbsp;", " ")
                .replace(Regex("\\s+"), " ")
                .trim()
        }

        fun sanitizeHtml(html: String): String {
            var clean = html
            var prev = ""
            val scriptRegex = Regex("<script[\\s\\S]*?</script>", RegexOption.IGNORE_CASE)
            val iframeRegex = Regex("<iframe[\\s\\S]*?</iframe>", RegexOption.IGNORE_CASE)
            val svgRegex = Regex("<svg[\\s\\S]*?</svg>", RegexOption.IGNORE_CASE)
            val styleRegex = Regex("<style[\\s\\S]*?</style>", RegexOption.IGNORE_CASE)
            val objectRegex = Regex("<object[\\s\\S]*?</object>", RegexOption.IGNORE_CASE)
            val embedRegex = Regex("<embed[^>]*>", RegexOption.IGNORE_CASE)
            while (clean != prev) {
                prev = clean
                clean = clean
                    .replace(scriptRegex, "")
                    .replace(iframeRegex, "")
                    .replace(svgRegex, "")
                    .replace(styleRegex, "")
                    .replace(objectRegex, "")
                    .replace(embedRegex, "")
            }
            return clean
                .replace(Regex("\\son[a-z]+\\s*=\\s*(\"[^\"]*\"|'[^']*'|[^\\s>]+)", RegexOption.IGNORE_CASE), "")
                .replace(Regex("(javascript|vbscript|data):", RegexOption.IGNORE_CASE), "#blocked:")
        }
    }
}

data class ArticleComment(
    val id: Int,
    val postId: Int,
    val parentId: Int = 0,
    val authorName: String,
    val authorAvatarUrl: String = "",
    val authorRoleLabel: String? = null,
    val content: String,
    val date: String,
) {
    companion object {
        fun fromJson(json: JSONObject, fallbackPostId: Int = 0): ArticleComment {
            val contentObj = json.optJSONObject("content")
            val rawContent = contentObj?.optString("rendered", "") ?: json.optString("content", "")
            val avatars = json.optJSONObject("author_avatar_urls")
            var avatar = json.optString("authorAvatarUrl", "").trim()
            if (avatar.isEmpty() && avatars != null) {
                avatar = avatars.optString("96", avatars.optString("48", "")).trim()
            }
            return ArticleComment(
                id = json.optInt("id", 0),
                postId = json.optInt("postId", json.optInt("post", fallbackPostId)),
                parentId = json.optInt("parentId", json.optInt("parent", 0)),
                authorName = BlogArticle.stripHtml(
                    json.optString("authorName", json.optString("author_name", "Reader")),
                ).ifEmpty { "Reader" },
                authorAvatarUrl = if (avatar.startsWith("https://")) avatar else "",
                authorRoleLabel = json.optString("authorRoleLabel", "").takeIf { it.isNotBlank() && it != "null" },
                content = BlogArticle.stripHtml(rawContent),
                date = json.optString("date", json.optString("date_gmt", "")),
            )
        }
    }
}
