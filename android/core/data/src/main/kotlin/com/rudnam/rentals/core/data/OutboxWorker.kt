package com.rudnam.rentals.core.data

import android.content.Context
import androidx.hilt.work.HiltWorker
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import dagger.assisted.Assisted
import dagger.assisted.AssistedInject
import dagger.hilt.android.qualifiers.ApplicationContext
import java.util.concurrent.TimeUnit
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Sends the changes kept on the phone (the outbox) once there's a
 * connection, and tries again later if it's lost meanwhile. WorkManager runs
 * it even if the app has closed since.
 */
@HiltWorker
class OutboxWorker @AssistedInject constructor(
    @Assisted context: Context,
    @Assisted params: WorkerParameters,
    private val notes: NotesRepository,
) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result = when (notes.sendPending()) {
        Outcome.Offline -> Result.retry()
        // Sent; refused ones wait for the user; signed out, the outbox goes with the session.
        else -> Result.success()
    }
}

/** Asks for the outbox to be sent. */
interface OutboxScheduler {
    fun schedule()
}

@Singleton
internal class WorkManagerOutboxScheduler @Inject constructor(
    @ApplicationContext private val context: Context,
) : OutboxScheduler {
    override fun schedule() {
        val request = OneTimeWorkRequestBuilder<OutboxWorker>()
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .build()
        // One at a time: a send already waiting covers this change too.
        WorkManager.getInstance(context).enqueueUniqueWork("outbox", ExistingWorkPolicy.KEEP, request)
    }
}
