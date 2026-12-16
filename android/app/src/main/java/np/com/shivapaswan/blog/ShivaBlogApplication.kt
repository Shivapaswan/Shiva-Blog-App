package np.com.shivapaswan.blog

import android.app.Application
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import np.com.shivapaswan.blog.data.firebase.FirebaseProvider
import np.com.shivapaswan.blog.data.local.ShivaBlogDatabase
import np.com.shivapaswan.blog.data.security.SecureStorageService

class ShivaBlogApplication : Application() {
    val applicationScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    lateinit var firebaseProvider: FirebaseProvider
        private set

    lateinit var secureStorage: SecureStorageService
        private set

    lateinit var database: ShivaBlogDatabase
        private set

    override fun onCreate() {
        super.onCreate()
        secureStorage = SecureStorageService(this)
        database = ShivaBlogDatabase.getInstance(this)
        firebaseProvider = FirebaseProvider(this).also { provider ->
            provider.initialize()
            applicationScope.launch {
                provider.testConnection()
            }
        }
    }
}
