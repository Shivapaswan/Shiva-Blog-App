package np.com.shivapaswan.blog.worker

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import np.com.shivapaswan.blog.ShivaBlogApplication
import np.com.shivapaswan.blog.cms.model.CmsArticle
import np.com.shivapaswan.blog.cms.model.CmsConflictException
import np.com.shivapaswan.blog.cms.network.CmsRepository

class DraftSyncWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val app = applicationContext as? ShivaBlogApplication ?: return Result.failure()
        val session = app.secureStorage.readSession()
        if (session.authHeader.isNullOrBlank()) return Result.success()

        val dao = app.database.dao()
        val pending = dao.getPendingSyncDrafts()
        if (pending.isEmpty()) return Result.success()

        val repo = CmsRepository(app.secureStorage)
        var hadTransientFailure = false

        for (entity in pending) {
            val article = CmsArticle.fromEntity(entity)
            try {
                repo.saveOrSubmitArticle(article, forceOverwrite = false)
                dao.deleteDraft(entity.localId)
            } catch (_: CmsConflictException) {
                // Keep locally queued so the author can resolve conflict manually in editor
            } catch (_: Exception) {
                hadTransientFailure = true
            }
        }

        return if (hadTransientFailure) Result.retry() else Result.success()
    }

    companion object {
        private const val WORK_NAME = "shiva_cms_draft_sync"

        fun enqueue(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val req = OneTimeWorkRequestBuilder<DraftSyncWorker>()
                .setConstraints(constraints)
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork(
                WORK_NAME,
                ExistingWorkPolicy.REPLACE,
                req,
            )
        }
    }
}
