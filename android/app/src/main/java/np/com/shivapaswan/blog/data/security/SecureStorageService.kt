package np.com.shivapaswan.blog.data.security

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import np.com.shivapaswan.blog.data.model.NotificationPreferences
import org.json.JSONObject

data class StoredCmsSession(
    val authHeader: String?,
    val role: String,
    val displayName: String?,
    val username: String?,
    val email: String?,
    val firstName: String?,
    val lastName: String?,
    val bio: String?,
    val photoUrl: String?,
    val currentSid: String?,
)

/**
 * Stores authentication tokens and session metadata exclusively inside
 * Android Keystore-backed EncryptedSharedPreferences.
 * Never persists administrator credentials.
 */
class SecureStorageService(context: Context) {
    private val masterKey: MasterKey = MasterKey.Builder(context)
        .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
        .build()

    private val prefs: SharedPreferences = EncryptedSharedPreferences.create(
        context,
        "shiva_blog_keystore_prefs",
        masterKey,
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
    )

    companion object {
        private const val KEY_AUTH_HEADER = "wp_auth_header"
        private const val KEY_ROLE = "wp_role"
        private const val KEY_DISPLAY_NAME = "wp_display_name"
        private const val KEY_USERNAME = "wp_username"
        private const val KEY_EMAIL = "wp_email"
        private const val KEY_FIRST_NAME = "wp_first_name"
        private const val KEY_LAST_NAME = "wp_last_name"
        private const val KEY_BIO = "wp_bio"
        private const val KEY_PHOTO_URL = "wp_photo_url"
        private const val KEY_CURRENT_SID = "current_sid"
        private const val KEY_LAST_AUTH_EPOCH = "last_auth_epoch"
        private const val KEY_THEME_MODE = "theme_mode"
        private const val KEY_INTEREST_SCORES = "interest_scores_json"
        private const val KEY_NOTIF_PREFS = "notif_prefs_json"
        private const val KEY_READER_FONT_SCALE = "reader_font_scale"
        private const val KEY_AUTO_REFRESH = "auto_refresh_enabled"
    }

    fun saveSession(
        authorizationHeader: String,
        role: String,
        displayName: String,
        username: String? = null,
        email: String? = null,
        firstName: String? = null,
        lastName: String? = null,
        bio: String? = null,
        photoUrl: String? = null,
        currentSid: String? = null,
    ) {
        prefs.edit().apply {
            putString(KEY_AUTH_HEADER, authorizationHeader)
            putString(KEY_ROLE, role)
            putString(KEY_DISPLAY_NAME, displayName)
            if (username != null) putString(KEY_USERNAME, username)
            if (email != null) putString(KEY_EMAIL, email)
            if (firstName != null) putString(KEY_FIRST_NAME, firstName)
            if (lastName != null) putString(KEY_LAST_NAME, lastName)
            if (bio != null) putString(KEY_BIO, bio)
            if (photoUrl != null) putString(KEY_PHOTO_URL, photoUrl)
            if (!currentSid.isNullOrBlank()) putString(KEY_CURRENT_SID, currentSid)
            putLong(KEY_LAST_AUTH_EPOCH, System.currentTimeMillis() / 1000L)
            apply()
        }
    }

    fun readSession(): StoredCmsSession {
        return StoredCmsSession(
            authHeader = prefs.getString(KEY_AUTH_HEADER, null),
            role = prefs.getString(KEY_ROLE, "subscriber") ?: "subscriber",
            displayName = prefs.getString(KEY_DISPLAY_NAME, null),
            username = prefs.getString(KEY_USERNAME, null),
            email = prefs.getString(KEY_EMAIL, null),
            firstName = prefs.getString(KEY_FIRST_NAME, null),
            lastName = prefs.getString(KEY_LAST_NAME, null),
            bio = prefs.getString(KEY_BIO, null),
            photoUrl = prefs.getString(KEY_PHOTO_URL, null),
            currentSid = prefs.getString(KEY_CURRENT_SID, null),
        )
    }

    fun isSessionExpired(maxAgeSeconds: Long = 7L * 24L * 60L * 60L): Boolean {
        val epoch = prefs.getLong(KEY_LAST_AUTH_EPOCH, 0L)
        if (epoch <= 0L) return false
        val now = System.currentTimeMillis() / 1000L
        return (now - epoch) > maxAgeSeconds
    }

    fun clearSession() {
        prefs.edit().apply {
            remove(KEY_AUTH_HEADER)
            remove(KEY_ROLE)
            remove(KEY_DISPLAY_NAME)
            remove(KEY_USERNAME)
            remove(KEY_EMAIL)
            remove(KEY_FIRST_NAME)
            remove(KEY_LAST_NAME)
            remove(KEY_BIO)
            remove(KEY_PHOTO_URL)
            remove(KEY_CURRENT_SID)
            remove(KEY_LAST_AUTH_EPOCH)
            apply()
        }
    }

    fun saveThemeMode(mode: String) {
        prefs.edit().putString(KEY_THEME_MODE, mode).apply()
    }

    fun readThemeMode(): String = prefs.getString(KEY_THEME_MODE, "dark") ?: "dark"

    fun saveNotificationPreferences(value: NotificationPreferences) {
        prefs.edit().putString(KEY_NOTIF_PREFS, value.toJsonString()).apply()
    }

    fun readNotificationPreferences(): NotificationPreferences =
        NotificationPreferences.fromJsonString(prefs.getString(KEY_NOTIF_PREFS, null))

    fun saveReaderFontScale(scale: Float) {
        prefs.edit().putFloat(KEY_READER_FONT_SCALE, scale.coerceIn(0.85f, 1.35f)).apply()
    }

    fun readReaderFontScale(): Float = prefs.getFloat(KEY_READER_FONT_SCALE, 1.0f)

    fun saveAutoRefreshEnabled(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_AUTO_REFRESH, enabled).apply()
    }

    fun readAutoRefreshEnabled(): Boolean = prefs.getBoolean(KEY_AUTO_REFRESH, true)

    fun recordCategoryInterest(categoryIds: List<Int>, weight: Int = 1) {
        if (categoryIds.isEmpty()) return
        val map = readCategoryInterestScores().toMutableMap()
        categoryIds.forEach { catId ->
            if (catId > 0) {
                map[catId] = (map[catId] ?: 0) + weight
            }
        }
        val json = JSONObject()
        map.forEach { (k, v) -> json.put(k.toString(), v) }
        prefs.edit().putString(KEY_INTEREST_SCORES, json.toString()).apply()
    }

    fun readCategoryInterestScores(): Map<Int, Int> {
        val raw = prefs.getString(KEY_INTEREST_SCORES, null) ?: return emptyMap()
        return try {
            val obj = JSONObject(raw)
            val result = mutableMapOf<Int, Int>()
            obj.keys().forEach { key ->
                val id = key.toIntOrNull()
                if (id != null && id > 0) {
                    result[id] = obj.optInt(key, 0)
                }
            }
            result
        } catch (_: Exception) {
            emptyMap()
        }
    }
}
