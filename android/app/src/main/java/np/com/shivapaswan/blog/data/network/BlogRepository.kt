package np.com.shivapaswan.blog.data.network

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import np.com.shivapaswan.blog.data.model.ArticleComment
import np.com.shivapaswan.blog.data.model.BlogArticle
import np.com.shivapaswan.blog.data.model.BlogCategory
import np.com.shivapaswan.blog.data.security.SecureStorageService
import okhttp3.ConnectionSpec
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

object HttpsClientFactory {
    val client: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectionSpecs(listOf(ConnectionSpec.MODERN_TLS))
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .writeTimeout(25, TimeUnit.SECONDS)
            .build()
    }

    fun requireHttps(url: String) {
        if (!url.startsWith("https://", ignoreCase = true)) {
            throw SecurityException("Only HTTPS connections are allowed.")
        }
    }
}

class BlogRepository(private val secureStorage: SecureStorageService) {
    companion object {
        private const val WP_V2 = "https://www.shivapaswan.com.np/wp-json/wp/v2"
        private const val SHIVA_CMS = "https://www.shivapaswan.com.np/wp-json/shiva-cms/v1"
        private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()
    }

    suspend fun fetchCategories(): List<BlogCategory> = withContext(Dispatchers.IO) {
        val url = "$WP_V2/categories?per_page=100&orderby=count&order=desc"
        HttpsClientFactory.requireHttps(url)
        val req = Request.Builder()
            .url(url)
            .header("Accept", "application/json")
            .header("User-Agent", "ShivaBlogAndroid/1.0")
            .get()
            .build()
        HttpsClientFactory.client.newCall(req).execute().use { res ->
            if (!res.isSuccessful) throw Exception("Unable to load categories (HTTP ${res.code})")
            val arr = JSONArray(res.body?.string().orEmpty())
            buildList {
                for (i in 0 until arr.length()) {
                    val item = arr.optJSONObject(i) ?: continue
                    val cat = BlogCategory.fromJson(item)
                    if (cat.id > 0 && cat.count > 0) add(cat)
                }
            }
        }
    }

    suspend fun fetchPosts(
        page: Int = 1,
        perPage: Int = 15,
        categoryId: Int? = null,
        search: String? = null,
    ): List<BlogArticle> = withContext(Dispatchers.IO) {
        val builder = "$WP_V2/posts".toHttpUrl().newBuilder()
            .addQueryParameter("page", page.coerceAtLeast(1).toString())
            .addQueryParameter("per_page", perPage.coerceIn(1, 50).toString())
            .addQueryParameter("_embed", "1")
        if (categoryId != null && categoryId > 0) {
            builder.addQueryParameter("categories", categoryId.toString())
        }
        if (!search.isNullOrBlank()) {
            builder.addQueryParameter("search", search.trim())
        }
        val url = builder.build().toString()
        HttpsClientFactory.requireHttps(url)

        val req = Request.Builder()
            .url(url)
            .header("Accept", "application/json")
            .header("User-Agent", "ShivaBlogAndroid/1.0")
            .get()
            .build()
        HttpsClientFactory.client.newCall(req).execute().use { res ->
            if (!res.isSuccessful) throw Exception("Unable to load posts (HTTP ${res.code})")
            val arr = JSONArray(res.body?.string().orEmpty())
            buildList {
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    runCatching { BlogArticle.fromRestJson(obj) }.getOrNull()?.let { add(it) }
                }
            }
        }
    }

    suspend fun fetchRelatedArticles(
        target: BlogArticle,
        page: Int = 1,
        perPage: Int = 10,
    ): List<BlogArticle> = withContext(Dispatchers.IO) {
        val primaryCat = target.categories.firstOrNull()?.id
        val fetched = runCatching { fetchPosts(page = page, perPage = perPage, categoryId = primaryCat) }
            .getOrDefault(emptyList())
            .toMutableList()
        if (fetched.count { it.id != target.id } < 4 && primaryCat != null) {
            val extra = runCatching { fetchPosts(page = page, perPage = perPage) }.getOrDefault(emptyList())
            fetched.addAll(extra)
        }
        val interestScores = secureStorage.readCategoryInterestScores()
        val targetCatIds = target.categories.map { it.id }.toSet()

        fetched
            .filter { it.id != target.id }
            .distinctBy { it.id }
            .sortedByDescending { candidate ->
                var score = 0
                candidate.categories.forEach { cat ->
                    if (cat.id in targetCatIds) score += 20
                    score += (interestScores[cat.id] ?: 0) * 3
                }
                score
            }
    }

    suspend fun fetchComments(postId: Int): List<ArticleComment> = withContext(Dispatchers.IO) {
        val pluginUrl = "$SHIVA_CMS/posts/$postId/comments"
        HttpsClientFactory.requireHttps(pluginUrl)
        runCatching {
            val req = Request.Builder().url(pluginUrl).header("Accept", "application/json").get().build()
            HttpsClientFactory.client.newCall(req).execute().use { res ->
                if (res.isSuccessful) {
                    val decoded = JSONObject(res.body?.string().orEmpty())
                    val rows = decoded.optJSONArray("comments") ?: JSONArray()
                    return@withContext buildList {
                        for (i in 0 until rows.length()) {
                            rows.optJSONObject(i)?.let { add(ArticleComment.fromJson(it, postId)) }
                        }
                    }
                }
            }
        }

        val v2Url = "$WP_V2/comments?post=$postId&per_page=50&orderby=date_gmt&order=desc"
        HttpsClientFactory.requireHttps(v2Url)
        val req = Request.Builder().url(v2Url).header("Accept", "application/json").get().build()
        HttpsClientFactory.client.newCall(req).execute().use { res ->
            if (!res.isSuccessful) return@withContext emptyList()
            val rows = JSONArray(res.body?.string().orEmpty())
            buildList {
                for (i in 0 until rows.length()) {
                    rows.optJSONObject(i)?.let { add(ArticleComment.fromJson(it, postId)) }
                }
            }
        }
    }

    suspend fun postComment(postId: Int, content: String, parentId: Int = 0): ArticleComment =
        withContext(Dispatchers.IO) {
            val authHeader = secureStorage.readSession().authHeader
                ?: throw Exception("Please sign in before posting a comment.")
            val clean = content.trim()
            if (clean.length < 2 || clean.length > 2000) {
                throw Exception("Comment must be between 2 and 2000 characters.")
            }

            val payload = JSONObject().apply {
                put("content", clean)
                if (parentId > 0) put("parentId", parentId)
            }
            val pluginUrl = "$SHIVA_CMS/posts/$postId/comments"
            HttpsClientFactory.requireHttps(pluginUrl)
            val req = Request.Builder()
                .url(pluginUrl)
                .header("Authorization", authHeader)
                .header("Accept", "application/json")
                .post(payload.toString().toRequestBody(JSON_MEDIA))
                .build()

            HttpsClientFactory.client.newCall(req).execute().use { res ->
                val raw = res.body?.string().orEmpty()
                if (res.isSuccessful) {
                    val obj = JSONObject(raw)
                    val row = obj.optJSONObject("comment") ?: obj
                    return@withContext ArticleComment.fromJson(row, postId)
                }
                val err = runCatching { JSONObject(raw).optString("message") }.getOrNull()
                    ?.takeIf { it.isNotBlank() } ?: "Unable to submit comment (HTTP ${res.code})."
                throw Exception(err)
            }
        }
}
