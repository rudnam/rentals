# The libraries (Retrofit, kotlinx.serialization, Room, Hilt, Compose) bring their own keep rules.

# WorkManager makes its input mergers and workers by reflection, and R8 (full mode) can drop
# the constructors it calls. Without these the outbox would never be sent in the background.
-keep class * extends androidx.work.InputMerger { public <init>(); }
-keep class * extends androidx.work.ListenableWorker { public <init>(android.content.Context, androidx.work.WorkerParameters); }
