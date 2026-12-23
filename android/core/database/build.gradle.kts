// The phone's copy of the server's notes, and the changes made on the phone not sent yet (Room).
plugins {
    alias(libs.plugins.rentals.android.library)
    alias(libs.plugins.rentals.android.room)
    alias(libs.plugins.rentals.hilt)
}

android { namespace = "com.rudnam.rentals.core.database" }

dependencies {
    api(project(":core:model"))
    implementation(libs.kotlinx.coroutines.android)
}
