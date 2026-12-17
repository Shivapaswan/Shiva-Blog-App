package np.com.shivapaswan.blog.data.local

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import kotlinx.coroutines.flow.Flow

@Entity(tableName = "cached_articles")
data class CachedArticleEntity(
    @PrimaryKey val id: Int,
    val title: String,
    val excerpt: String,
    val contentHtml: String,
    val publishedDate: String,
    val link: String,
    val authorName: String,
    val featuredImageUrl: String,
    val categoriesJson: String,
    val updatedAtEpochMs: Long,
)

@Entity(tableName = "bookmarks")
data class BookmarkEntity(
    @PrimaryKey val id: Int,
    val title: String,
    val excerpt: String,
    val contentHtml: String,
    val publishedDate: String,
    val link: String,
    val authorName: String,
    val featuredImageUrl: String,
    val categoriesJson: String,
    val savedAtEpochMs: Long,
)

@Entity(tableName = "cms_drafts")
data class CmsDraftEntity(
    @PrimaryKey val localId: String,
    val wpPostId: Int?,
    val title: String,
    val contentHtml: String,
    val excerpt: String,
    val status: String,
    val payloadJson: String,
    val revision: Int,
    val baseRevision: Int,
    val pendingSync: Boolean,
    val updatedAt: String,
)

@Dao
interface ShivaBlogDao {
    @Query("SELECT * FROM cached_articles ORDER BY publishedDate DESC LIMIT 100")
    suspend fun getCachedArticles(): List<CachedArticleEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertCachedArticles(items: List<CachedArticleEntity>)

    @Query("DELETE FROM cached_articles")
    suspend fun clearCachedArticles()

    @Query("SELECT * FROM bookmarks ORDER BY savedAtEpochMs DESC")
    fun observeBookmarks(): Flow<List<BookmarkEntity>>

    @Query("SELECT * FROM bookmarks ORDER BY savedAtEpochMs DESC")
    suspend fun getBookmarks(): List<BookmarkEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertBookmark(bookmark: BookmarkEntity)

    @Query("DELETE FROM bookmarks WHERE id = :postId")
    suspend fun deleteBookmark(postId: Int)

    @Query("SELECT * FROM cms_drafts ORDER BY updatedAt DESC")
    suspend fun getAllDrafts(): List<CmsDraftEntity>

    @Query("SELECT * FROM cms_drafts WHERE pendingSync = 1 ORDER BY updatedAt ASC")
    suspend fun getPendingSyncDrafts(): List<CmsDraftEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertDraft(draft: CmsDraftEntity)

    @Query("DELETE FROM cms_drafts WHERE localId = :localId")
    suspend fun deleteDraft(localId: String)
}

@Database(
    entities = [CachedArticleEntity::class, BookmarkEntity::class, CmsDraftEntity::class],
    version = 1,
    exportSchema = false,
)
abstract class ShivaBlogDatabase : RoomDatabase() {
    abstract fun dao(): ShivaBlogDao

    companion object {
        @Volatile
        private var INSTANCE: ShivaBlogDatabase? = null

        fun getInstance(context: Context): ShivaBlogDatabase {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: Room.databaseBuilder(
                    context.applicationContext,
                    ShivaBlogDatabase::class.java,
                    "shiva_blog_native.db",
                ).fallbackToDestructiveMigration().build().also { INSTANCE = it }
            }
        }
    }
}
