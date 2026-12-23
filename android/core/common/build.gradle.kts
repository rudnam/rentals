// Small things every layer shares: coroutine dispatchers, the app-wide scope and the clock.
plugins {
    alias(libs.plugins.rentals.android.library)
    alias(libs.plugins.rentals.hilt)
}

android { namespace = "com.rudnam.rentals.core.common" }

dependencies {
    implementation(libs.kotlinx.coroutines.android)
}
