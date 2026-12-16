package np.com.shivapaswan.blog.data.firebase

import android.content.Context
import android.util.Log
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.SetOptions
import com.google.firebase.firestore.Source
import kotlinx.coroutines.tasks.await
import np.com.shivapaswan.blog.R
import np.com.shivapaswan.blog.data.model.BlogArticle
import org.json.JSONArray
import org.json.JSONObject

enum class OperationType(val wire: String) {
    CREATE("create"),
    UPDATE("update"),
    DELETE("delete"),
    LIST("list"),
    GET("get"),
    WRITE("write"),
}

class FirestorePermissionException(
    val infoJson: String,
    cause: Throwable? = null,
) : Exception(infoJson, cause)

class FirebaseProvider(private val context: Context) {
    lateinit var app: FirebaseApp
        private set

    lateinit var auth: FirebaseAuth
        private set

    lateinit var firestore: FirebaseFirestore
        private set

    val webClientId: String by lazy {
        context.getString(R.string.default_web_client_id).trim()
    }

    val firestoreDatabaseId: String by lazy {
        context.getString(R.string.firebase_firestore_database_id).trim()
    }

    fun initialize() {
        val existing = FirebaseApp.getApps(context)
        app = if (existing.isNotEmpty()) {
            FirebaseApp.getInstance()
        } else {
            val options = FirebaseOptions.Builder()
                .setProjectId(context.getString(R.string.firebase_project_id).trim())
                .setApplicationId(context.getString(R.string.firebase_app_id).trim())
                .setApiKey(context.getString(R.string.firebase_api_key).trim())
                .setStorageBucket(context.getString(R.string.firebase_storage_bucket).trim())
                .setGcmSenderId(context.getString(R.string.firebase_messaging_sender_id).trim())
                .build()
            FirebaseApp.initializeApp(context, options)
        }
        auth = FirebaseAuth.getInstance(app)
        // Always bind to the named Firestore database ID, never (default).
        firestore = FirebaseFirestore.getInstance(app, firestoreDatabaseId)
    }

    suspend fun testConnection() {
        try {
            firestore.collection("test").document("connection").get(Source.SERVER).await()
        } catch (e: Exception) {
            val msg = e.message.orEmpty()
            if (msg.contains("the client is offline", ignoreCase = true)) {
                Log.e("ShivaFirebase", "Please check your Firebase configuration: $msg")
            }
        }
    }

    fun handleFirestoreError(
        error: Throwable,
        operationType: OperationType,
        path: String?,
    ): Nothing {
        val user = auth.currentUser
        val providers = JSONArray().apply {
            user?.providerData?.forEach { info ->
                put(
                    JSONObject().apply {
                        put("providerId", info.providerId)
                        put("email", info.email ?: JSONObject.NULL)
                    },
                )
            }
        }
        val authInfo = JSONObject().apply {
            put("userId", user?.uid ?: JSONObject.NULL)
            put("email", user?.email ?: JSONObject.NULL)
            put("emailVerified", user?.isEmailVerified ?: JSONObject.NULL)
            put("isAnonymous", user?.isAnonymous ?: JSONObject.NULL)
            put("tenantId", user?.tenantId ?: JSONObject.NULL)
            put("providerInfo", providers)
        }
        val errInfo = JSONObject().apply {
            put("error", error.message ?: error.toString())
            put("operationType", operationType.wire)
            put("path", path ?: JSONObject.NULL)
            put("authInfo", authInfo)
        }
        val payload = errInfo.toString()
        Log.e("ShivaFirestoreError", payload)
        throw FirestorePermissionException(payload, error)
    }

    suspend fun ensureUserProfileDoc(
        overrideDisplayName: String? = null,
        overridePhotoUrl: String? = null,
        themePreference: String = "system",
    ) {
        val user = auth.currentUser ?: return
        if (user.isAnonymous) return
        val uid = user.uid
        val path = "users/$uid"
        val docRef = firestore.collection("users").document(uid)
        try {
            val snap = docRef.get().await()
            val safeName = (overrideDisplayName ?: user.displayName ?: "Shiva Blog Reader")
                .trim()
                .ifEmpty { "Shiva Blog Reader" }
                .take(100)
            val safeEmail = (user.email ?: "").trim().take(160)
            val candidatePhoto = (overridePhotoUrl ?: user.photoUrl?.toString().orEmpty()).trim()
            val safePhoto = if (candidatePhoto.startsWith("https://")) candidatePhoto.take(500) else ""
            val safeTheme = if (themePreference in setOf("light", "dark", "system")) themePreference else "system"

            if (!snap.exists()) {
                val payload = hashMapOf<String, Any>(
                    "uid" to uid,
                    "displayName" to safeName,
                    "email" to safeEmail,
                    "themePreference" to safeTheme,
                    "notifyNewPosts" to true,
                    "notifyVacancies" to true,
                    "notifyResults" to true,
                    "notifyExamRoutines" to true,
                    "createdAt" to FieldValue.serverTimestamp(),
                    "updatedAt" to FieldValue.serverTimestamp(),
                )
                if (safePhoto.isNotEmpty()) {
                    payload["photoURL"] = safePhoto
                }
                docRef.set(payload).await()
            } else {
                val updates = hashMapOf<String, Any>(
                    "displayName" to safeName,
                    "updatedAt" to FieldValue.serverTimestamp(),
                )
                if (safePhoto.isNotEmpty()) {
                    updates["photoURL"] = safePhoto
                }
                docRef.set(updates, SetOptions.merge()).await()
            }
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.WRITE, path)
        }
    }

    suspend fun updateThemePreference(theme: String) {
        val user = auth.currentUser ?: return
        if (user.isAnonymous) return
        val safeTheme = if (theme in setOf("light", "dark", "system")) theme else "system"
        val path = "users/${user.uid}"
        try {
            firestore.collection("users").document(user.uid)
                .update(
                    mapOf(
                        "themePreference" to safeTheme,
                        "updatedAt" to FieldValue.serverTimestamp(),
                    ),
                )
                .await()
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, path)
        }
    }

    suspend fun syncBookmark(article: BlogArticle, save: Boolean) {
        val user = auth.currentUser ?: return
        if (user.isAnonymous) return
        val postIdStr = article.id.toString()
        val path = "users/${user.uid}/bookmarks/$postIdStr"
        val ref = firestore.collection("users").document(user.uid)
            .collection("bookmarks").document(postIdStr)
        try {
            if (save) {
                val cleanLink = article.link.replaceFirst("http://", "https://").trim()
                if (!Regex("^https://(www\\.)?shivapaswan\\.com\\.np/.*$").matches(cleanLink)) {
                    return
                }
                val slug = cleanLink.trimEnd('/').substringAfterLast('/').ifEmpty { postIdStr }.take(240)
                val catName = (article.categories.firstOrNull()?.name ?: "News").trim().take(80).ifEmpty { "News" }
                val payload = hashMapOf<String, Any>(
                    "ownerId" to user.uid,
                    "postId" to postIdStr,
                    "title" to article.title.trim().take(300).ifEmpty { "Article" },
                    "slug" to slug,
                    "link" to cleanLink.take(500),
                    "excerpt" to article.excerpt.trim().take(1000),
                    "categoryName" to catName,
                    "publishedDate" to article.publishedDate.trim().take(40).ifEmpty { "2026-01-01" },
                    "createdAt" to FieldValue.serverTimestamp(),
                )
                if (article.featuredImageUrl.startsWith("https://")) {
                    payload["featuredImage"] = article.featuredImageUrl.take(500)
                }
                ref.set(payload).await()
            } else {
                ref.delete().await()
            }
        } catch (e: Exception) {
            handleFirestoreError(
                e,
                if (save) OperationType.CREATE else OperationType.DELETE,
                path,
            )
        }
    }
}
