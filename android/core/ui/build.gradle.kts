// Pieces of screen that know the app's models: pages, times in the app's language, the server's messages.
plugins {
    alias(libs.plugins.rentals.android.library.compose)
}

android { namespace = "com.rudnam.rentals.core.ui" }

dependencies {
    api(project(":core:model"))
    api(project(":core:designsystem"))
    api(project(":core:data"))
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.browser)
}
